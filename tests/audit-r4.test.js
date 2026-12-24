import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Store, mapKv, derivePasswordVersion } from "../src/core.js";
import { handleRequest, parseProofMultipart, rateIdentity } from "../src/app.js";
import { storePage, adminPage } from "../src/pages.js";

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=", "base64"));
const fresh = (opts = {}) => new Store(mapKv(), { adminPassword: "kata-sandi-tes", stagingEnabled: true, environment: "staging-demo", ...opts });
const req = (path, opts = {}) => new Request("http://staging.demo" + path, opts);
const jsonReq = (path, body, headers = {}) => req(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
async function login(store, password = "kata-sandi-tes") {
  const page = await handleRequest(req("/admin"), store);
  const loginCookie = page.headers.getSetCookie()[0].split(";")[0];
  const res = await handleRequest(jsonReq("/api/admin/login", { password }, { cookie: loginCookie, "x-csrf-token": loginCookie.split("=")[1] }), store);
  const all = res.headers.getSetCookie();
  const cookie = all.map((c) => c.split(";")[0]).join("; ");
  const csrf = Object.fromEntries(cookie.split("; ").map((kv) => kv.split("="))).tera_csrf;
  return { cookie, csrf, status: res.status };
}

test("r4-1: patch settings parsial dari seed fresh masing-masing terpisah jalan", () => {
  const cases = [
    [{ gachaTierAmounts: { kecil: 3000, sedang: 7000, besar: 20000 } }, (s) => s.gachaTierAmounts.besar === 20000],
    [{ voucherDemoAmount: 9000 }, (s) => s.voucherDemoAmount === 9000],
    [{ voucherDemoCode: "BARUDEMO" }, (s) => s.voucherDemoCode === "BARUDEMO"],
    [{ verificationMinutes: 120 }, (s) => s.verificationMinutes === 120],
    [{ voucherMinSpend: 10000 }, (s) => s.voucherMinSpend === 10000],
  ];
  for (const [patch, check] of cases) {
    const store = fresh(); // seed fresh baru untuk tiap patch parsial
    const next = store.updateSettings(patch);
    assert.ok(check(next), JSON.stringify(patch));
    assert.ok(next.operatingHoursText.length > 0, "jam operasional bawaan nyata");
  }
  const flash = fresh();
  const now = flash.now();
  const next = flash.updateSettings({
    flashSaleEnabled: true, flashSaleItemId: "a1", flashSalePrice: 10000,
    flashSaleStartsAt: now - 1000, flashSaleEndsAt: now + 60000,
  });
  assert.equal(next.flashSaleEnabled, true);
  assert.equal(flash.publicCatalog().find((i) => i.id === "a1").price, 10000);
  // Kunci parsial bernilai undefined tidak menghapus nilai bawaan.
  assert.equal(fresh().updateSettings({ operatingHoursText: undefined, voucherDemoAmount: 1000 }).operatingHoursText.length > 0, true);
});

test("r4-2: replay idempotency tanpa kredensial baru, token sah tidak dicabut", async () => {
  const store = fresh();
  const body = { items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [], idempotencyKey: "kunci-r4-tes-123456" };
  const a = await store.checkout(body);
  assert.equal(a.trackingToken.length, 64);
  const replay = await store.checkout(body);
  assert.equal(replay.order.id, a.order.id);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.trackingToken, null);
  assert.equal((await store.tracking(a.trackingToken)).id, a.order.id);
  assert.equal(store.item("a1").stock, 4); // tidak dobel reservasi
});

test("r4-3: guard staging isi data saat ini, konfirmasi reset, wrangler tanpa environment bawaan", async () => {
  const store = fresh();
  await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [], idempotencyKey: "kunci-r4-guard-123" });
  assert.throws(() => store.stagingReset(), /konfirmasi destruktif/);
  assert.throws(() => store.stagingReset("iya"), /konfirmasi destruktif/);
  // Transaksi dari environment lain masuk ke database staging yang sama.
  const produksi = new Store(store.kv, { adminPassword: "kata-sandi-tes", environment: "production" });
  await produksi.checkout({ items: [{ id: "a2", qty: 1 }], username: "PembeliLain", voucherCodes: [], idempotencyKey: "kunci-r4-prod-1234" });
  assert.throws(() => store.stagingReset("reset-data-demo"), /isi data saat ini/);
  assert.throws(() => store.stagingAdvanceTime(1000), /isi data saat ini/);
  const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.ok(!/^ENVIRONMENT\s*=/m.test(wrangler), "ENVIRONMENT tidak bawaan wrangler");
  assert.ok(!/^STAGING_DEMO\s*=/m.test(wrangler), "STAGING_DEMO tidak bawaan wrangler");
  // HTTP reset tanpa konfirmasi ditolak, dengan konfirmasi jalan.
  const s2 = fresh();
  const { cookie, csrf } = await login(s2);
  const noConfirm = await handleRequest(jsonReq("/api/admin/staging/reset", {}, { cookie, "x-csrf-token": csrf }), s2);
  assert.equal(noConfirm.status, 409);
  const ok = await handleRequest(jsonReq("/api/admin/staging/reset", { confirm: "reset-data-demo" }, { cookie, "x-csrf-token": csrf }), s2);
  assert.equal(ok.status, 200);
});

test("r4-4: gacha satu klaim per subnet, cookie device bertanda tangan", async () => {
  const store = fresh({ rng: () => 0.5 });
  store.claimGacha({ username: "PemainSatu", deviceId: "dev-1", networkId: "subnet-sama" });
  assert.throws(
    () => store.claimGacha({ username: "PemainDua", deviceId: "dev-2", networkId: "subnet-sama" }),
    /batas harian/
  );
  // Cookie device karangan tidak diterima sebagai device lama.
  const forged = await handleRequest(jsonReq("/api/gacha", { username: "PemainTiga" }, { cookie: "tera_device=" + "a".repeat(32) + ".tandatanganpalsu" }), store);
  assert.equal(forged.status, 201);
  const setCookie = forged.headers.getSetCookie().join("\n");
  assert.match(setCookie, /tera_device=[a-f0-9]{32}\.[a-f0-9]{24}/);
  // Cookie bertanda tangan yang sah dipakai lagi, klaim kedua device sama ditolak.
  const deviceCookie = setCookie.split(";")[0];
  const again = await handleRequest(jsonReq("/api/gacha", { username: "PemainEmpat" }, { cookie: deviceCookie }), store);
  assert.equal(again.status, 409);
});

test("r4-5: ember rate limit per aksi dan user-agent, login tetap subnet murni", () => {
  const mk = (ua, ip = "1.2.3.4") => req("/api/checkout", { headers: { "cf-connecting-ip": ip, "user-agent": ua } });
  assert.notEqual(rateIdentity(mk("BrowserA"), true, "checkout"), rateIdentity(mk("BrowserB"), true, "checkout"));
  assert.equal(rateIdentity(mk("BrowserA"), true, "login"), rateIdentity(mk("BrowserB", "1.2.3.99"), true, "login"));
  assert.notEqual(rateIdentity(mk("BrowserA"), false, "checkout"), rateIdentity(mk("BrowserB"), false, "checkout"));
  const store = fresh();
  store.rateLimit("checkout", "ember-a", 1, 60000);
  assert.throws(() => store.rateLimit("checkout", "ember-a", 1, 60000), /Terlalu banyak/);
  store.rateLimit("tracking", "ember-a", 1, 60000); // aksi lain ember sendiri
});

test("r4-6: rotasi password otomatis menggugurkan sesi tanpa version bump manual", async () => {
  const kv = mapKv();
  const v1 = await derivePasswordVersion("kata-sandi-tes");
  const v2 = await derivePasswordVersion("kata-sandi-baru");
  assert.notEqual(v1, v2);
  assert.equal(v1, await derivePasswordVersion("kata-sandi-tes"));
  const before = new Store(kv, { adminPassword: "kata-sandi-tes", passwordVersion: v1, stagingEnabled: true, environment: "staging-demo" });
  const token = await before.adminLogin("kata-sandi-tes");
  assert.equal(await before.adminSession(token), true);
  const after = new Store(kv, { adminPassword: "kata-sandi-baru", passwordVersion: v2, stagingEnabled: true, environment: "staging-demo" });
  assert.equal(await after.adminSession(token), false);
  const sessions = JSON.stringify(kv.list("session:"));
  assert.ok(!sessions.includes("kata-sandi"), "password tidak tersimpan di sesi");
});

test("r4-7: multipart kokoh, bukti yatim dibersihkan, struktur gambar divalidasi", async () => {
  const boundary = "----batasTesR4";
  const fileWithFakeBoundary = Buffer.concat([
    Buffer.from(PNG),
    Buffer.from("\r\n--" + boundary + "JUNK\r\nbukan delimiter\r\n"),
  ]);
  const raw = Buffer.concat([
    Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"proof\"; filename=\"bukti.png\"\r\nContent-Type: image/png\r\n\r\n"),
    fileWithFakeBoundary,
    Buffer.from("\r\n--" + boundary + "\r\nContent-Disposition: form-data; name=\"trackingToken\"\r\n\r\ntoken-tes\r\n--" + boundary + "--\r\n"),
  ]);
  const parsed = parseProofMultipart(new Uint8Array(raw), "multipart/form-data; boundary=" + boundary);
  assert.equal(parsed.token, "token-tes");
  assert.deepEqual([...parsed.fileBytes], [...fileWithFakeBoundary]);
  // Bagian ganda dan bagian asing ditolak.
  const dup = Buffer.from(
    "--" + boundary + "\r\nContent-Disposition: form-data; name=\"proof\"\r\n\r\nx\r\n" +
    "--" + boundary + "\r\nContent-Disposition: form-data; name=\"proof\"\r\n\r\ny\r\n--" + boundary + "--\r\n"
  );
  assert.throws(() => parseProofMultipart(new Uint8Array(dup), "multipart/form-data; boundary=" + boundary), /tidak sah/);
  const asing = Buffer.from(
    "--" + boundary + "\r\nContent-Disposition: form-data; name=\"jahat\"\r\n\r\nx\r\n--" + boundary + "--\r\n"
  );
  assert.throws(() => parseProofMultipart(new Uint8Array(asing), "multipart/form-data; boundary=" + boundary), /tidak sah/);
  // Bukti tergantikan tidak jadi yatim, dan sweep membersihkan yatim.
  const store = fresh();
  const o = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [], idempotencyKey: "kunci-r4-bukti-123" });
  await store.uploadProof(o.trackingToken, { bytes: PNG, contentType: "image/png" });
  await store.uploadProof(o.trackingToken, { bytes: PNG, contentType: "image/png" });
  assert.equal(store.kv.list("proof:").length, 1);
  store.put("proof:prf_yatim", { id: "prf_yatim", orderId: "ord_hilang", demo: true, base64: "" });
  store.sweepExpired();
  assert.equal(store.proof("prf_yatim"), null);
  // PNG dengan CRC chunk rusak ditolak walau header dan dimensinya sah.
  const rusak = new Uint8Array(PNG);
  rusak[40] ^= 0xff;
  await assert.rejects(store.uploadProof(o.trackingToken, { bytes: rusak, contentType: "image/png" }), /harus gambar/);
});

test("r4-8: voucher perubahan parsial dari seed fresh langsung berlaku di checkout", async () => {
  const store = fresh();
  store.updateSettings({ voucherDemoAmount: 9000 });
  const a = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"], idempotencyKey: "kunci-r4-voucher1" });
  assert.equal(a.order.discount, 9000);
  const s2 = fresh();
  s2.updateSettings({ voucherDemoCode: "BARUDEMO" });
  const b = await s2.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: ["BARUDEMO"], idempotencyKey: "kunci-r4-voucher2" });
  assert.equal(b.order.discount, 5000);
  await assert.rejects(
    s2.checkout({ items: [{ id: "a2", qty: 1 }], username: "PembeliLain", voucherCodes: ["HEMATDEMO"], idempotencyKey: "kunci-r4-voucher3" }),
    /tidak bisa dipakai/
  );
});

test("r4-9: halaman saveCart aman, kunci submit, zona waktu, pratinjau, target sentuh, label manusia", () => {
  const page = storePage();
  assert.match(page, /function saveCart\(\)\{try\{localStorage\.setItem/);
  assert.match(page, /voucherPreviewBtn/);
  assert.match(page, /Pratinjau demo/);
  assert.match(page, /proofFileInfo/);
  assert.match(page, /image\/webp.*2\*1024\*1024/s);
  assert.match(page, /min-height:44px/);
  assert.match(page, /\.qty button\{width:44px;height:44px/);
  assert.match(page, /overflow-wrap:anywhere/);
  const admin = adminPage(true);
  assert.match(admin, /STATE_LABELS/);
  assert.match(admin, /stateLabel\(o\.state\)/);
  assert.match(admin, /stateLabel\(h\.to\)/);
  assert.ok(!admin.includes('esc(o.state)'), "status snake_case tidak tampil mentah di admin");
  assert.match(admin, /let acting=false/);
  assert.match(admin, /buttons\.forEach\(b=>b\.disabled=true\)/);
  assert.match(admin, /localDateTimeValue/);
  assert.match(admin, /zona waktu perangkat admin/);
  assert.ok(!admin.includes("toISOString().slice(0,16)"), "flash sale tidak lagi ditampilkan sebagai UTC mentah");
  assert.match(admin, /confirm:"reset-data-demo"/);
});
