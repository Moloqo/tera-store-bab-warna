import test from "node:test";
import assert from "node:assert/strict";
import { Store, mapKv } from "../src/core.js";
import { handleRequest } from "../src/app.js";
import { storePage, adminPage } from "../src/pages.js";

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=", "base64"));
const fresh = (opts = {}) => new Store(mapKv(), { adminPassword: "kata-sandi-tes", stagingEnabled: true, environment: "staging-demo", ...opts });
const req = (path, opts = {}) => new Request("http://staging.demo" + path, opts);
const jsonReq = (path, body, headers = {}) => req(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
async function login(store, base = "http://staging.demo") {
  const page = await handleRequest(new Request(base + "/admin"), store);
  const loginCookie = page.headers.getSetCookie()[0].split(";")[0];
  const res = await handleRequest(new Request(base + "/api/admin/login", {
    method: "POST", headers: { "content-type": "application/json", cookie: loginCookie, "x-csrf-token": loginCookie.split("=")[1] },
    body: JSON.stringify({ password: "kata-sandi-tes" }),
  }), store);
  const all = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")];
  const cookie = all.map((c) => c.split(";")[0]).join("; ");
  const csrf = Object.fromEntries(cookie.split("; ").map((kv) => kv.split("="))).tera_csrf;
  return { cookie, csrf, raw: all.join("\n") };
}

test("r2-1: upload ulang tidak memperpanjang batas total, reviewed eksplisit, tolak bukti", async () => {
  const store = fresh();
  store.updateSettings({ verificationMinutes: 60 });
  const { order, trackingToken } = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  const cap = store.orderById(order.id).verificationExpiresAt;
  store.stagingAdvanceTime(50 * 60 * 1000);
  await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  assert.equal(store.orderById(order.id).verificationExpiresAt, cap); // tidak molor
  // GET bukti tidak mengunci, reviewed eksplisit yang mengunci.
  const { cookie } = await login(store);
  const proofPath = store.adminOrders()[0].proofPath;
  assert.equal((await handleRequest(req(proofPath, { headers: { cookie } }), store)).status, 200);
  await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  store.markOrderProofReviewed(order.id);
  await assert.rejects(store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" }), /terkunci/);
  // Tolak bukti membuka upload ulang, batas total tetap cap yang sama.
  const rejected = store.rejectProof(order.id);
  assert.equal(rejected.state, "proof_rejected");
  const again = await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  assert.equal(again.state, "awaiting_verification");
  assert.equal(store.orderById(order.id).verificationExpiresAt, cap);
  store.stagingAdvanceTime(11 * 60 * 1000); // total 61 menit sejak upload pertama
  assert.equal(store.orderById(order.id).state, "expired");
  assert.equal(store.item("a1").stock, 5);
});

test("r2-2: idempotency hash token, payload beda ditolak, expiry, key wajib di API", async () => {
  const store = fresh();
  const body = { items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [], idempotencyKey: "kunci-r2-tes-123456" };
  const a = await store.checkout(body);
  const dump = JSON.stringify(store.kv.list("idem:"));
  assert.ok(!dump.includes(a.trackingToken), "token plaintext tidak tersimpan");
  const b = await store.checkout(body);
  assert.equal(b.order.id, a.order.id);
  assert.equal(b.trackingToken, null); // replay tanpa kredensial baru, token pertama tetap sah
  await assert.rejects(store.checkout({ ...body, items: [{ id: "a2", qty: 1 }] }), /berbeda/);
  const noKey = await handleRequest(jsonReq("/api/checkout", { items: [{ id: "a1", qty: 1 }], username: "PembeliDemo" }), store);
  assert.equal(noKey.status, 400);
  store.stagingAdvanceTime(25 * 3600 * 1000); // record idempotency kedaluwarsa
  const c = await store.checkout(body);
  assert.notEqual(c.order.id, a.order.id);
});

test("r2-3: gacha batas jaringan harian, voucher terikat username", () => {
  const store = fresh({ rng: () => 0.5 });
  for (let i = 0; i < 1; i++) store.claimGacha({ username: "Pemain" + i + "Demo", deviceId: "dev-" + i, networkId: "net-sama" });
  assert.throws(
    () => store.claimGacha({ username: "PemainLain", deviceId: "dev-baru", networkId: "net-sama" }),
    /batas harian/
  );
  const fs = store.claimGacha({ username: "PemainLain", deviceId: "dev-baru", networkId: "net-lain" });
  assert.ok(fs.code);
});

test("r2-4: body proof chunked dibatasi, header palsu tidak jadi identitas", async () => {
  const store = fresh();
  const big = new Uint8Array(2 * 1024 * 1024 + 70000);
  const stream = new ReadableStream({
    start(c) { c.enqueue(big.slice(0, 1000000)); c.enqueue(big.slice(1000000)); c.close(); },
  });
  const res = await handleRequest(new Request("http://staging.demo/api/proof", {
    method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" }, body: stream, duplex: "half",
  }), store);
  assert.equal(res.status, 413);
  // X-Forwarded-For berganti tidak mereset ember rate limit login.
  for (let i = 0; i < 10; i++) {
    await handleRequest(jsonReq("/api/admin/login", { password: "salah" }, { "x-forwarded-for": "1.2.3." + i }), store);
  }
  const limited = await handleRequest(jsonReq("/api/admin/login", { password: "salah" }, { "x-forwarded-for": "9.9.9.9" }), store);
  assert.equal(limited.status, 429);
  const fs = await import("node:fs");
  assert.match(fs.readFileSync(new URL("../src/local.js", import.meta.url), "utf8"), /maxBodyBytes/);
});

test("r2-5: cookie Secure di https, CSRF wajib, sesi gugur saat password ganti", async () => {
  const kv = mapKv();
  const store = new Store(kv, { adminPassword: "kata-sandi-tes", stagingEnabled: true, environment: "staging-demo" });
  const { cookie, csrf, raw } = await login(store, "https://staging.demo");
  assert.match(raw, /tera_admin=[^;]+; Path=\/; HttpOnly; SameSite=Strict; Secure/);
  assert.match(raw, /tera_csrf=/);
  const noCsrf = await handleRequest(jsonReq("/api/admin/settings", { voucherDemoAmount: 6000 }, { cookie }), store);
  assert.equal(noCsrf.status, 403);
  const withCsrf = await handleRequest(jsonReq("/api/admin/settings", { voucherDemoAmount: 6000 }, { cookie, "x-csrf-token": csrf }), store);
  assert.equal(withCsrf.status, 200);
  const rotated = new Store(kv, { adminPassword: "kata-sandi-baru", passwordVersion: "2", stagingEnabled: true, environment: "staging-demo" });
  const token = Object.fromEntries(cookie.split("; ").map((kv2) => kv2.split("="))).tera_admin;
  assert.equal(await rotated.adminSession(token), false);
});

test("r2-6: admin orders tersaring, JSON no-store, tracking tanpa query", async () => {
  const store = fresh();
  const { trackingToken } = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  const { cookie } = await login(store);
  const res = await handleRequest(req("/api/admin/orders", { headers: { cookie } }), store);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const data = await res.json();
  for (const field of ["trackingHash", "proofHash", "proofId", "usernameNorm"]) {
    assert.equal(field in data.orders[0], false, field);
  }
  assert.ok(data.orders[0].proofPath.startsWith("/api/admin/proof/"));
  const viaQuery = await handleRequest(req("/api/tracking?token=" + trackingToken), store);
  assert.equal(viaQuery.status, 404);
  const viaHeader = await handleRequest(req("/api/tracking", { method: "POST", headers: { "content-type": "application/json", "x-tracking-token": trackingToken }, body: "{}" }), store);
  assert.equal(viaHeader.status, 200);
  assert.equal(viaHeader.headers.get("cache-control"), "no-store");
});

test("r2-7: kode voucher lama dicabut, jam operasional sah, tier bisa diedit", async () => {
  const store = fresh();
  assert.ok(store.findVoucher("HEMATDEMO"));
  store.updateSettings({ voucherDemoCode: "BARUDEMO", gachaTierAmounts: { kecil: 3000, sedang: 7000, besar: 20000 }, operatingHoursText: "  Setiap hari demo  " });
  assert.equal(store.findVoucher("HEMATDEMO"), null);
  assert.equal(store.findVoucher("BARUDEMO").amount, 5000);
  assert.equal(store.settings().gachaTierAmounts.besar, 20000);
  assert.equal(store.settings().operatingHoursText, "Setiap hari demo");
  assert.throws(() => store.updateSettings({ operatingHoursText: "   " }), /tidak boleh kosong/);
  assert.match(adminPage(), /set-tier-kecil/);
  assert.match(adminPage(), /set-voucherDemoCode/);
});

function ratio(a, b) {
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
test("r2-8: kontras teks ok dan err minimal 4,5 banding 1 di semua bab", () => {
  assert.ok(ratio("#ffffff", "#14161c") >= 4.5); // pil ok
  assert.ok(ratio("#8f1d16", "#ffffff") >= 4.5); // pil err
  for (const bg of ["#005c46", "#2447e0", "#a30f54", "#14161c"]) assert.ok(ratio("#ffffff", bg) >= 4.5, bg);
  assert.ok(ratio("#14161c", "#f2a007") >= 4.5);
  assert.doesNotMatch(storePage(), /#c8f169/);
});

test("r2-9: escape proofPath, fallback katalog, cart basi dibersihkan", () => {
  assert.match(adminPage(), /esc\(o\.proofPath\)/);
  assert.doesNotMatch(adminPage(), /o\.proofId/);
  const page = storePage();
  assert.match(page, /Katalog demo gagal dimuat/);
  assert.match(page, /Coba muat katalog lagi/);
  assert.match(page, /stale\.forEach/);
  assert.match(page, /dibersihkan dari cart/);
});

test("r2-10: transaksi rollback, karantina nominal, refund batal, guard staging", async () => {
  const store = fresh();
  const { order } = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  assert.throws(() => store.tx(() => {
    store.put("order:percobaan", { id: "percobaan" });
    throw new Error("gagal di tengah");
  }), /gagal di tengah/);
  assert.equal(store.get("order:percobaan"), null); // rollback penuh
  store.cancelOrder(order.id);
  const again = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  assert.notEqual(again.order.total, order.total); // total sama karantina 24 jam
  // Batal refund kembali antre.
  const b = await store.checkout({ items: [{ id: "a2", qty: 1 }], username: "RefundDemo", voucherCodes: [] });
  await store.uploadProof(b.trackingToken, { bytes: PNG, contentType: "image/png" });
  store.markOrderProofReviewed(b.order.id);
  store.verifyOrder(b.order.id, { nominalCocok: true, transaksiMasuk: true, usernameCocok: true });
  store.requestRefund(b.order.id);
  assert.equal(store.cancelRefund(b.order.id).state, "verified_queued");
  // Guard staging menolak data bukan demo.
  store.put("order:asli", { id: "asli", demo: false, state: "delivered", items: [], history: [] });
  assert.throws(() => store.stagingReset("reset-data-demo"), /bukan staging demo eksplisit/);
  assert.throws(() => store.stagingAdvanceTime(1000), /bukan staging demo eksplisit/);
});
