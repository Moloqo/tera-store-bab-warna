import test from "node:test";
import assert from "node:assert/strict";
import { Store, mapKv, validRobloxUsername } from "../src/core.js";
import { handleRequest } from "../src/app.js";
import { storePage, adminPage } from "../src/pages.js";

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=", "base64"));
const fresh = (opts = {}) => new Store(mapKv(), { adminPassword: "kata-sandi-tes", stagingEnabled: true, environment: "staging-demo", ...opts });
const req = (path, opts = {}) => new Request("http://staging.demo" + path, opts);
const jsonReq = (path, body, headers = {}) => req(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
async function cookie(store) {
  const page = await handleRequest(req("/admin"), store);
  const loginCookie = page.headers.getSetCookie()[0].split(";")[0];
  const res = await handleRequest(jsonReq("/api/admin/login", { password: "kata-sandi-tes" }, { cookie: loginCookie, "x-csrf-token": loginCookie.split("=")[1] }), store);
  const all = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")];
  return all.map((c) => c.split(";")[0]).join("; ");
}
function csrfOf(cookieHeader) {
  return Object.fromEntries(cookieHeader.split("; ").map((kv) => kv.split("="))).tera_csrf;
}

test("audit 1: username markup ditolak server, render escape", async () => {
  const store = fresh();
  assert.equal(validRobloxUsername("<script>alert(1)</script>"), false);
  await assert.rejects(store.checkout({ items: [{ id: "a1", qty: 1 }], username: "<img src=x onerror=alert(1)>", voucherCodes: [] }), /Format username/);
  assert.match(adminPage(), /esc\(o\.username\)/);
  assert.match(storePage(), /esc\(i\.name\)/);
  assert.doesNotMatch(adminPage(), /"<strong>"\+o\.username/);
});

test("audit 2: duplikat cart digabung, stok tidak minus", async () => {
  const store = fresh();
  await assert.rejects(store.checkout({ items: [{ id: "a1", qty: 5 }, { id: "a1", qty: 5 }], username: "PembeliDemo", voucherCodes: [] }), /tidak cukup/);
  assert.equal(store.item("a1").stock, 5);
  const { order } = await store.checkout({ items: [{ id: "a1", qty: 2 }, { id: "a1", qty: 2 }], username: "PembeliDemo", voucherCodes: [] });
  assert.equal(order.items.length, 1);
  assert.equal(store.item("a1").stock, 1);
});

test("audit 3: tanpa password lingkungan, login fail-closed semua jalur", async () => {
  const store = new Store(mapKv(), {});
  await assert.rejects(store.adminLogin(""), /salah/);
  await assert.rejects(store.adminLogin("demo-admin-tera"), /salah/);
  const fs = await import("node:fs");
  assert.doesNotMatch(fs.readFileSync(new URL("../src/local.js", import.meta.url), "utf8"), /demo-admin-tera/);
});

test("audit 4: endpoint staging mati tanpa flag, hidup dengan flag", async () => {
  const off = fresh({ stagingEnabled: false, environment: "" });
  const c1 = await cookie(off);
  assert.equal((await handleRequest(req("/api/admin/staging/reset", { method: "POST", headers: { cookie: c1, "x-csrf-token": csrfOf(c1) } }), off)).status, 404);
  const on = fresh({ stagingEnabled: true });
  const c2 = await cookie(on);
  assert.equal((await handleRequest(jsonReq("/api/admin/staging/time", { advanceMs: 1000 }, { cookie: c2, "x-csrf-token": csrfOf(c2) }), on)).status, 200);
  assert.match(adminPage(true), /confirm\(/);
});

test("audit 5: awaiting_verification kedaluwarsa melepas slot dan stok", async () => {
  const store = fresh();
  store.updateSettings({ verificationMinutes: 60 });
  const { order, trackingToken } = await store.checkout({ items: [{ id: "c3", qty: 2 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"] });
  await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  assert.equal(store.item("c3").stock, 0);
  store.stagingAdvanceTime(61 * 60 * 1000);
  assert.equal(store.orderById(order.id).state, "expired");
  assert.equal(store.item("c3").stock, 2);
  const again = await store.checkout({ items: [{ id: "c3", qty: 1 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"] });
  assert.notEqual(again.order.total, order.total); // total sama masih karantina nominal
});

test("audit 6: bukti terkunci sesudah diperiksa, verifikasi terikat hash, header aman", async () => {
  const store = fresh();
  const { order, trackingToken } = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  const c = await cookie(store);
  const proofId = store.orderById(order.id).proofId;
  const res = await handleRequest(req("/api/admin/proof/" + proofId, { headers: { cookie: c } }), store);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.match(res.headers.get("content-security-policy"), /sandbox/);
  store.markProofReviewed(proofId); // reviewed eksplisit, bukan efek GET bukti
  await assert.rejects(store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" }), /terkunci/);
  assert.throws(() => store.verifyOrder(order.id, { nominalCocok: true, transaksiMasuk: true, usernameCocok: true, proofHash: "hash-lain" }), /berubah/);
  // polyglot magic bytes saja ditolak
  const s2 = fresh();
  const o2 = await s2.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  await assert.rejects(s2.uploadProof(o2.trackingToken, { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6]), contentType: "image/png" }), /harus gambar/);
});

test("audit 7: idempotency checkout tidak dobel order", async () => {
  const store = fresh();
  const body = { items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [], idempotencyKey: "kunci-checkout-tes-123" };
  const a = await store.checkout(body);
  const b = await store.checkout(body);
  assert.equal(a.order.id, b.order.id);
  assert.equal(b.idempotentReplay, true);
  assert.equal(store.item("a1").stock, 4);
  assert.match(storePage(), /btn\.disabled=true/);
});

test("audit 8 dan 10: gacha format ketat, kode 80 bit tidak menimpa", () => {
  const store = fresh({ rng: () => 0.5 });
  assert.throws(() => store.claimGacha({ username: "a b", deviceId: "d1" }), /Format username/);
  const claim = store.claimGacha({ username: "PembeliDemo", deviceId: "d1" });
  assert.match(claim.code, /^GACHA-[0-9A-F]{20}$/);
  assert.throws(() => store.claimGacha({ username: "OrangLain", deviceId: "d1" }), /device/);
});

test("audit 9: body besar, cart banyak, dan rate limit ditolak", async () => {
  const store = fresh();
  const big = await handleRequest(jsonReq("/api/checkout", { items: [], username: "PembeliDemo", pad: "x".repeat(70000) }), store);
  assert.equal(big.status, 413);
  await assert.rejects(store.checkout({ items: Array.from({ length: 51 }, () => ({ id: "a1", qty: 1 })), username: "PembeliDemo", voucherCodes: [] }), /maksimal 50/);
  for (let i = 0; i < 10; i++) await handleRequest(jsonReq("/api/admin/login", { password: "salah" }), store);
  const limited = await handleRequest(jsonReq("/api/admin/login", { password: "salah" }), store);
  assert.equal(limited.status, 429);
});

test("audit 11: katalog publik tanpa nonaktif dan tanpa stok persis", async () => {
  const store = fresh();
  store.updateItem("a2", { active: false });
  const data = await (await handleRequest(req("/api/catalog"), store)).json();
  assert.equal(data.items.some(i => i.id === "a2"), false);
  assert.equal(data.items.every(i => !("stock" in i) && "availability" in i), true);
});

test("audit 12: cart rusak aman, item basi ada tombol hapus", () => {
  const page = storePage();
  assert.match(page, /catch\(e\)\{return new Map\(\)\}/);
  assert.match(page, /Item demo sudah tidak tersedia/);
});

function ratio(a, b) {
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
test("audit 13: kontras teks kecil minimal 4,5 banding 1", () => {
  for (const bg of ["#005c46", "#2447e0", "#a30f54", "#14161c"]) assert.ok(ratio("#ffffff", bg) >= 4.5, bg);
  assert.ok(ratio("#14161c", "#f2a007") >= 4.5);
  assert.ok(ratio("#ffffff", "#14161c") >= 4.5); // label roda gacha
  assert.doesNotMatch(storePage(), /opacity:\.7|opacity:\.85/);
});

test("audit 14: settings dan item divalidasi, reset mereset settings", () => {
  const store = fresh();
  assert.throws(() => store.updateSettings({ uniqueNominalMax: 51 }), /1 sampai 50/);
  assert.throws(() => store.updateSettings({ paymentMinutes: 31 }), /5 sampai 30/);
  assert.throws(() => store.updateItem("a1", { price: -1 }), /Harga item/);
  assert.throws(() => store.updateItem("a1", { stock: -5 }), /Stok item/);
  store.updateSettings({ voucherDemoAmount: 9000 });
  store.stagingReset("reset-data-demo");
  assert.equal(store.settings().voucherDemoAmount, 5000);
});

test("audit 15: flash sale server berakhir tepat waktu", async () => {
  const store = fresh();
  const now = store.now();
  store.updateSettings({ flashSaleEnabled: true, flashSaleItemId: "a1", flashSalePrice: 10000, flashSaleStartsAt: now - 1000, flashSaleEndsAt: now + 60000 });
  assert.equal(store.publicCatalog().find(i => i.id === "a1").price, 10000);
  const sale = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  assert.equal(sale.order.subtotal, 10000);
  store.stagingAdvanceTime(61000);
  assert.equal(store.publicCatalog().find(i => i.id === "a1").price, 25000);
});
