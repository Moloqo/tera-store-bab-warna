import test from "node:test";
import assert from "node:assert/strict";
import { Store, mapKv } from "../src/core.js";
import { handleRequest, trustedClientBucket, parseProofMultipart } from "../src/app.js";
import { storePage, adminPage } from "../src/pages.js";

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64"));
const fresh = (opts = {}) => new Store(mapKv(), { adminPassword: "kata-sandi-tes", stagingEnabled: true, environment: "staging-demo", ...opts });
const req = (path, opts = {}) => new Request("http://staging.demo" + path, opts);
const jsonReq = (path, body, headers = {}) => req(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
async function login(store, base = "http://staging.demo") {
  const page = await handleRequest(new Request(base + "/admin"), store);
  const loginCookie = page.headers.getSetCookie()[0].split(";")[0];
  const res = await handleRequest(new Request(base + "/api/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: loginCookie, "x-csrf-token": loginCookie.split("=")[1] },
    body: JSON.stringify({ password: "kata-sandi-tes" }),
  }), store);
  const all = res.headers.getSetCookie();
  const cookie = all.map((c) => c.split(";")[0]).join("; ");
  const csrf = Object.fromEntries(cookie.split("; ").map((kv) => kv.split("="))).tera_csrf;
  return { cookie, csrf, raw: all.join("\n"), status: res.status };
}
function ratio(a, b) {
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

test("r3-1: settings dari seed fresh dan seed lama tanpa jam operasional semua jalan", () => {
  // Seed fresh: patch tier, flash sale, kode voucher, jam operasional.
  const store = fresh();
  const now = store.now();
  const next = store.updateSettings({
    gachaTierAmounts: { kecil: 3000, sedang: 7000, besar: 20000 },
    voucherDemoCode: "BARUDEMO",
    operatingHoursText: "Setiap hari demo",
    flashSaleEnabled: true, flashSaleItemId: "a1", flashSalePrice: 10000,
    flashSaleStartsAt: now - 1000, flashSaleEndsAt: now + 60000,
  });
  assert.equal(next.gachaTierAmounts.besar, 20000);
  assert.equal(next.operatingHoursText, "Setiap hari demo");
  assert.equal(store.publicCatalog().find((i) => i.id === "a1").price, 10000);
  assert.match(adminPage(true), /set-flashSaleEnabled/);
  // Seed lama yang settings tersimpannya belum punya operatingHoursText.
  const kv = mapKv();
  const lama = new Store(kv, { adminPassword: "kata-sandi-tes", stagingEnabled: true, environment: "staging-demo" });
  lama.seedIfNeeded();
  const stored = lama.get("settings");
  delete stored.operatingHoursText;
  lama.put("settings", stored);
  assert.ok(lama.settings().operatingHoursText.length > 0);
  assert.equal(lama.updateSettings({ voucherDemoAmount: 9000 }).voucherDemoAmount, 9000);
  assert.throws(() => lama.updateSettings({ operatingHoursText: "   " }), /tidak boleh kosong/);
});

test("r3-2: token tracking acak independen, replay rotasi, key sesudah TTL tidak menimpa", async () => {
  const store = fresh();
  const body = { items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [], idempotencyKey: "kunci-r3-tes-123456" };
  const a = await store.checkout(body);
  assert.equal(a.trackingToken.length, 64);
  const dump = JSON.stringify(store.kv.list(""));
  assert.ok(!dump.includes(a.trackingToken), "token plaintext tidak tersimpan di mana pun");
  const b = await store.checkout(body);
  assert.equal(b.order.id, a.order.id);
  assert.notEqual(b.trackingToken, a.trackingToken);
  await assert.rejects(store.tracking(a.trackingToken), /tidak ketemu/); // token lama dicabut
  assert.equal((await store.tracking(b.trackingToken)).id, a.order.id);
  store.stagingAdvanceTime(25 * 3600 * 1000);
  const c = await store.checkout(body);
  assert.notEqual(c.order.id, a.order.id);
  assert.equal((await store.tracking(b.trackingToken)).id, a.order.id); // tracking lama utuh
});

test("r3-3: guard staging environment dan provenance, geser waktu divalidasi", async () => {
  // Data ditanam di luar staging, lalu flag dinyalakan: tetap menolak,
  // walau semua order berlabel demo.
  const kv = mapKv();
  const produksi = new Store(kv, { adminPassword: "kata-sandi-tes" });
  await produksi.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  const menyamar = new Store(kv, { adminPassword: "kata-sandi-tes", stagingEnabled: true, environment: "staging-demo" });
  assert.throws(() => menyamar.stagingReset(), /bukan staging demo eksplisit/);
  assert.throws(() => menyamar.stagingAdvanceTime(1000), /bukan staging demo eksplisit/);
  // Flag saja tanpa environment staging-demo tidak cukup.
  const flagSaja = fresh({ environment: "production" });
  assert.equal(flagSaja.stagingEnabled, false);
  assert.throws(() => flagSaja.stagingReset(), /bukan staging demo eksplisit/);
  const store = fresh();
  store.seedIfNeeded();
  for (const bad of [-1, Number.NaN, 1.5, "besok", 32 * 24 * 3600 * 1000]) {
    assert.throws(() => store.stagingAdvanceTime(bad), /Geser waktu/, String(bad));
  }
  assert.ok(store.stagingAdvanceTime(1000) >= 1000);
  store.stagingReset();
  assert.ok(store.get("meta:provenance"));
});

test("r3-4: gacha batas jaringan subnet dan batas jujur", () => {
  const store = fresh({ rng: () => 0.5 });
  store.claimGacha({ username: "PemainSatu", deviceId: "dev-1", networkId: "subnet-sama" });
  store.claimGacha({ username: "PemainDua", deviceId: "dev-2", networkId: "subnet-sama" });
  assert.throws(
    () => store.claimGacha({ username: "PemainTiga", deviceId: "dev-3", networkId: "subnet-sama" }),
    /batas harian/
  );
  const page = storePage();
  assert.match(page, /batas per jaringan/);
});

test("r3-5: cf-connecting-ip hanya dipercaya lewat Cloudflare, ember subnet", async () => {
  const forged = req("/api/admin/login", { headers: { "cf-connecting-ip": "1.2.3.4" } });
  assert.equal(trustedClientBucket(forged, false), "tanpa-cloudflare");
  assert.equal(trustedClientBucket(forged, true), "1.2.3.0/24");
  const rotasi = req("/api/admin/login", { headers: { "cf-connecting-ip": "1.2.3.99" } });
  assert.equal(trustedClientBucket(rotasi, true), "1.2.3.0/24"); // rotasi di subnet sama tidak mereset
  // Header palsu berganti-ganti tanpa bukti Cloudflare tetap satu ember.
  const store = fresh();
  for (let i = 0; i < 10; i++) {
    await handleRequest(jsonReq("/api/admin/login", { password: "salah" }, { "cf-connecting-ip": "5.5.5." + i }), store);
  }
  const limited = await handleRequest(jsonReq("/api/admin/login", { password: "salah" }, { "cf-connecting-ip": "6.6.6.6" }), store);
  assert.equal(limited.status, 429);
});

test("r3-6: sesi tanpa hash password, Secure host bukan lokal, login CSRF, cabut sesi", async () => {
  const store = fresh();
  const noCsrf = await handleRequest(jsonReq("/api/admin/login", { password: "kata-sandi-tes" }), store);
  assert.equal(noCsrf.status, 403);
  const { cookie, csrf, raw, status } = await login(store); // http host bukan lokal
  assert.equal(status, 200);
  assert.match(raw, /tera_admin=[^;]+; Path=\/; HttpOnly; SameSite=Strict; Secure/);
  const sessions = JSON.stringify(store.kv.list("session:"));
  assert.ok(!sessions.includes("passwordHash"), "sesi tidak menyimpan hash password");
  const token = Object.fromEntries(cookie.split("; ").map((kv) => kv.split("="))).tera_admin;
  assert.equal(await store.adminSession(token), true);
  const revoke = await handleRequest(jsonReq("/api/admin/sessions/revoke-all", {}, { cookie, "x-csrf-token": csrf }), store);
  assert.equal(revoke.status, 200);
  assert.equal(await store.adminSession(token), false);
  // Origin asing ditolak walau token CSRF benar.
  const asing = await handleRequest(jsonReq("/api/admin/login", { password: "kata-sandi-tes" }, { origin: "https://jahat.example" }), store);
  assert.equal(asing.status, 403);
});

test("r3-7: kontras teks kecil admin dan toko minimal 4,5 banding 1", () => {
  assert.ok(ratio("#005c3f", "#e2f2e8") >= 4.5); // ok admin terang
  assert.ok(ratio("#0b3d2a", "#bfe8d2") >= 4.5); // ok admin gelap
  assert.ok(ratio("#8f1d16", "#ffffff") >= 4.5); // err admin terang
  assert.ok(ratio("#7a1710", "#ffd9d4") >= 4.5); // err admin gelap
  assert.ok(ratio("#ffffff", "#14161c") >= 4.5); // ok toko
  for (const bg of ["#005c46", "#2447e0", "#a30f54", "#14161c"]) assert.ok(ratio("#ffffff", bg) >= 4.5, bg);
  assert.ok(ratio("#14161c", "#f2a007") >= 4.5);
  assert.match(adminPage(), /\.adminwrap \.ok\{color:#005c3f;background:#e2f2e8\}/);
});

test("r3-8: siklus voucher used tetap used, kode kembali hidup, oracle generik", async () => {
  const store = fresh();
  // Pakai HEMATDEMO sampai used.
  const a = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"] });
  await store.uploadProof(a.trackingToken, { bytes: PNG, contentType: "image/png" });
  store.markOrderProofReviewed(a.order.id);
  store.verifyOrder(a.order.id, { nominalCocok: true, transaksiMasuk: true, usernameCocok: true });
  store.updateSettings({ voucherDemoAmount: 9000 });
  await assert.rejects(
    store.checkout({ items: [{ id: "a2", qty: 1 }], username: "OrangLain", voucherCodes: ["HEMATDEMO"] }),
    /tidak bisa dipakai/
  ); // used tidak segar lagi walau nilai berubah
  // Kode diganti lalu kembali: hidup lagi dengan nilai terbaru.
  const s2 = fresh();
  assert.ok(s2.findVoucher("HEMATDEMO"));
  s2.updateSettings({ voucherDemoCode: "BARUDEMO" });
  assert.equal(s2.findVoucher("HEMATDEMO"), null);
  s2.updateSettings({ voucherDemoCode: "HEMATDEMO", voucherDemoAmount: 7000 });
  assert.equal(s2.findVoucher("HEMATDEMO").amount, 7000);
  // Oracle: semua kegagalan pesan dan kode yang sama.
  const messages = [];
  for (const code of ["NGAWUR", "BARUDEMO"]) {
    try { s2.validateVoucher(code, 999999, "pembelidemo"); } catch (e) { messages.push(e.code + "|" + e.message); }
  }
  const claim = s2.claimGacha({ username: "PemilikDemo", deviceId: "dev-1" });
  try { s2.validateVoucher(claim.code, 999999, "oranglain"); } catch (e) { messages.push(e.code + "|" + e.message); }
  assert.equal(new Set(messages).size, 1);
});

test("r3-9: multipart tanpa duplikasi, timeout body, bom dekompresi ditolak", async () => {
  const form = new FormData();
  form.append("proof", new Blob([PNG], { type: "image/png" }), "bukti.png");
  form.append("trackingToken", "token-tes");
  const request = new Request("http://staging.demo/api/proof", { method: "POST", body: form });
  const raw = new Uint8Array(await request.arrayBuffer());
  const parsed = parseProofMultipart(raw, request.headers.get("content-type"));
  assert.equal(parsed.token, "token-tes");
  assert.deepEqual([...parsed.fileBytes], [...PNG]);
  assert.equal(parsed.fileBytes.buffer, raw.buffer); // view, bukan salinan
  // Body yang tidak pernah selesai kena timeout.
  const store = fresh();
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("{")); } });
  const slow = await handleRequest(new Request("http://staging.demo/api/tracking", {
    method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half",
  }), store, { bodyTimeoutMs: 50 });
  assert.equal(slow.status, 408);
  // Header PNG dimensi raksasa ditolak sebelum decode.
  const bomb = new Uint8Array(PNG);
  bomb[16] = 0x00; bomb[17] = 0x01; bomb[18] = 0x00; bomb[19] = 0x00; // lebar 65536
  const o = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  await assert.rejects(store.uploadProof(o.trackingToken, { bytes: bomb, contentType: "image/png" }), /harus gambar/);
  // Encoding terkompresi ditolak.
  const gz = await handleRequest(jsonReq("/api/tracking", { token: "x" }, { "content-encoding": "gzip" }), store);
  assert.equal(gz.status, 415);
});

test("r3-10: hero kosong, cart basi konsisten, aksi admin per status, dark mode, timer server", async () => {
  const page = storePage();
  assert.match(page, /Katalog demo masih kosong/);
  assert.match(page, /catalogLoaded/);
  assert.match(page, /serverNow\(\)/);
  assert.match(page, /scroll-margin-top/);
  assert.match(page, /prefers-color-scheme:dark/);
  assert.match(page, /queueInfo.*muncul setelah pembayaran terverifikasi/s);
  const admin = adminPage(true);
  assert.match(admin, /o\.state==="awaiting_verification"/);
  assert.match(admin, /o\.state==="verified_queued"/);
  assert.match(admin, /o\.state==="refund_pending"/);
  assert.match(admin, /prefers-color-scheme:dark/);
  const store = fresh();
  const catalog = await (await handleRequest(req("/api/catalog"), store)).json();
  assert.ok(Math.abs(catalog.serverNow - Date.now()) < 60000);
  const checkout = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  assert.ok(checkout.serverNow);
});
