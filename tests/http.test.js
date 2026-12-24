import test from "node:test";
import assert from "node:assert/strict";
import { Store, mapKv } from "../src/core.js";
import { handleRequest } from "../src/app.js";

function fresh() {
  return new Store(mapKv(), { adminPassword: "demo-admin-tera", rng: () => 0.5, stagingEnabled: true, environment: "staging-demo" });
}

function req(path, opts = {}) {
  return new Request("http://staging.demo" + path, opts);
}

function jsonReq(path, body, headers = {}) {
  return req(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function adminCookie(store) {
  const page = await handleRequest(req("/admin"), store);
  const loginCookie = page.headers.getSetCookie()[0].split(";")[0];
  const loginCsrf = loginCookie.split("=")[1];
  const res = await handleRequest(jsonReq("/api/admin/login", { password: "demo-admin-tera" }, { cookie: loginCookie, "x-csrf-token": loginCsrf }), store);
  assert.equal(res.status, 200);
  const all = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")];
  return all.map((c) => c.split(";")[0]).join("; ");
}
function csrf(cookie) {
  return { cookie, "x-csrf-token": Object.fromEntries(cookie.split("; ").map((kv) => kv.split("="))).tera_csrf };
}

test("halaman toko Bab warna, URL bersih, tanpa pintu admin", async () => {
  const store = fresh();
  for (const path of ["/", "/katalog", "/keranjang", "/checkout", "/lacak", "/gacha"]) {
    const res = await handleRequest(req(path), store);
    assert.equal(res.status, 200, path);
    const body = await res.text();
    assert.match(body, /Bab warna/);
    assert.match(body, /demo/);
    assert.ok(!body.includes("/admin"), "toko tidak boleh menautkan admin");
    assert.ok(!body.includes('href="#'), "tidak ada tautan tanda pagar di halaman");
  }
  const admin = await handleRequest(req("/admin"), store);
  assert.equal(admin.status, 200);
  assert.match(await admin.text(), /Admin terpisah/);
});

test("alur penuh lewat HTTP: checkout, bukti, verifikasi, terkirim, tracking", async () => {
  const store = fresh();
  const catalog = await (await handleRequest(req("/api/catalog"), store)).json();
  assert.equal(catalog.items.length, 9);

  const checkoutRes = await handleRequest(jsonReq("/api/checkout", {
    items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"],
    idempotencyKey: "kunci-http-tes-123456",
  }), store);
  assert.equal(checkoutRes.status, 201);
  const { order, trackingToken } = await checkoutRes.json();
  assert.equal(order.total, 25000 - 5000 + order.uniqueNominal);

  const form = new FormData();
  form.append("trackingToken", trackingToken);
  form.append("proof", new Blob([new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=","base64"))], { type: "image/png" }), "bukti.png");
  const proofRes = await handleRequest(req("/api/proof", { method: "POST", body: form }), store);
  assert.equal(proofRes.status, 200);
  assert.equal((await proofRes.json()).order.state, "awaiting_verification");

  // Bukti privat: tanpa sesi admin ditolak.
  const ordersAnon = await handleRequest(req("/api/admin/orders"), store);
  assert.equal(ordersAnon.status, 401);

  const cookie = await adminCookie(store);
  const orders = await (await handleRequest(req("/api/admin/orders", { headers: { cookie } }), store)).json();
  assert.equal("proofId" in orders.orders[0], false);
  assert.equal("trackingHash" in orders.orders[0], false);
  const proofId = orders.orders[0].proofPath.split("/").pop();
  assert.ok(proofId.startsWith("prf_"));
  const proofAnon = await handleRequest(req("/api/admin/proof/" + proofId), store);
  assert.equal(proofAnon.status, 401);
  const proofAdmin = await handleRequest(req("/api/admin/proof/" + proofId, { headers: { cookie } }), store);
  assert.equal(proofAdmin.status, 200);
  assert.equal(proofAdmin.headers.get("content-type"), "image/png");

  const reviewed = await handleRequest(jsonReq(`/api/admin/orders/${order.id}/proof-reviewed`, {}, csrf(cookie)), store);
  assert.equal(reviewed.status, 200);
  const verify = await handleRequest(jsonReq(
    `/api/admin/orders/${order.id}/verify`,
    { checklist: { nominalCocok: true, transaksiMasuk: true, usernameCocok: true } },
    csrf(cookie)
  ), store);
  assert.equal(verify.status, 200);

  const deliver = await handleRequest(jsonReq(`/api/admin/orders/${order.id}/deliver`, {}, csrf(cookie)), store);
  assert.equal(deliver.status, 200);
  assert.equal((await deliver.json()).order.state, "delivered");

  const tracking = await (await handleRequest(jsonReq("/api/tracking", { token: trackingToken }), store)).json();
  assert.equal(tracking.order.state, "delivered");
  const trackingQuery = await handleRequest(req("/api/tracking?token=" + trackingToken), store);
  assert.equal(trackingQuery.status, 404); // token tidak lewat query lagi
  const trackingSalah = await handleRequest(jsonReq("/api/tracking", { token: "ngawur" }), store);
  assert.equal(trackingSalah.status, 404);
});

test("upload tanpa file ditolak jelas", async () => {
  const store = fresh();
  const form = new FormData();
  form.append("trackingToken", "apa-aja");
  const res = await handleRequest(req("/api/proof", { method: "POST", body: form }), store);
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /Belum ada file bukti/);
});

test("gacha HTTP memasang cookie device dan klaim kedua ditolak", async () => {
  const store = fresh();
  const first = await handleRequest(jsonReq("/api/gacha", { username: "PembeliDemo" }), store);
  assert.equal(first.status, 201);
  const cookie = first.headers.get("set-cookie").split(";")[0];
  assert.match(cookie, /tera_device=/);
  const second = await handleRequest(jsonReq("/api/gacha", { username: "OrangLain" }, { cookie }), store);
  assert.equal(second.status, 409);
});

test("staging reset dan jalan pintas waktu terlindung sesi admin", async () => {
  const store = fresh();
  const anonReset = await handleRequest(req("/api/admin/staging/reset", { method: "POST" }), store);
  assert.equal(anonReset.status, 401);
  const anonTime = await handleRequest(jsonReq("/api/admin/staging/time", { advanceMs: 1000 }), store);
  assert.equal(anonTime.status, 401);
  const cookie = await adminCookie(store);
  const okTime = await handleRequest(jsonReq("/api/admin/staging/time", { advanceMs: 1000 }, csrf(cookie)), store);
  assert.equal(okTime.status, 200);
});

test("logout HTTP memutus sesi, cookie lama tidak bisa masuk lagi", async () => {
  const store = fresh();
  const cookie = await adminCookie(store);
  const before = await handleRequest(req("/api/admin/orders", { headers: { cookie } }), store);
  assert.equal(before.status, 200);
  await handleRequest(req("/api/admin/logout", { method: "POST", headers: csrf(cookie) }), store);
  const after = await handleRequest(req("/api/admin/orders", { headers: { cookie } }), store);
  assert.equal(after.status, 401);
});
