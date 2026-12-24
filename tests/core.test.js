import test from "node:test";
import assert from "node:assert/strict";
import { Store, mapKv } from "../src/core.js";

function freshStore(opts = {}) {
  return new Store(mapKv(), { adminPassword: "demo-admin-tera", stagingEnabled: true, environment: "staging-demo", ...opts });
}

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=","base64"));

async function paidOrder(store, username = "PembeliDemo") {
  const { order, trackingToken } = await store.checkout({
    items: [{ id: "a1", qty: 1 }], username, voucherCodes: [],
  });
  await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  store.markProofReviewed(store.orderById(order.id).proofId);
  return { order, trackingToken };
}

test("checkout: harga dan total dari server, nominal unik maks tambah Rp50", async () => {
  const store = freshStore();
  const { order } = await store.checkout({
    items: [{ id: "a1", qty: 2 }, { id: "b3", qty: 1 }],
    username: "PembeliDemo", voucherCodes: ["HEMATDEMO"],
  });
  assert.equal(order.subtotal, 25000 * 2 + 12000);
  assert.equal(order.discount, 5000);
  assert.ok(order.uniqueNominal >= 1 && order.uniqueNominal <= 50);
  assert.equal(order.total, order.subtotal - order.discount + order.uniqueNominal);
  assert.equal(order.state, "awaiting_payment");
  assert.equal(store.item("a1").stock, 3); // tereservasi
});

test("checkout: username kosong dan cart kosong ditolak jelas", async () => {
  const store = freshStore();
  await assert.rejects(
    store.checkout({ items: [{ id: "a1", qty: 1 }], username: "  ", voucherCodes: [] }),
    /Username Roblox masih kosong/
  );
  await assert.rejects(
    store.checkout({ items: [], username: "PembeliDemo", voucherCodes: [] }),
    /Cart masih kosong/
  );
});

test("cart basi divalidasi ulang: stok kurang dan stok habis ditolak", async () => {
  const store = freshStore();
  await assert.rejects(
    store.checkout({ items: [{ id: "a3", qty: 1 }], username: "PembeliDemo", voucherCodes: [] }),
    /Stok demo/
  );
  await assert.rejects(
    store.checkout({ items: [{ id: "c3", qty: 3 }], username: "PembeliDemo", voucherCodes: [] }),
    /tidak cukup/
  );
});

test("voucher stack ditolak, voucher salah ditolak, satu voucher terkunci", async () => {
  const store = freshStore();
  await assert.rejects(
    store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO", "HEMATDEMO"] }),
    /tidak bisa ditumpuk/
  );
  await assert.rejects(
    store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: ["NGAWUR"] }),
    /tidak bisa dipakai/
  );
  await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"] });
  await assert.rejects(
    store.checkout({ items: [{ id: "a2", qty: 1 }], username: "OrangLain", voucherCodes: ["HEMATDEMO"] }),
    /tidak bisa dipakai/
  );
});

test("nominal unik tidak bentrok antar order pending, slot penuh ditolak", async () => {
  const store = freshStore();
  store.updateItem("b3", { stock: 100 });
  const uniques = new Set();
  for (let i = 0; i < 50; i++) {
    const { order } = await store.checkout({
      items: [{ id: "b3", qty: 1 }], username: "Pembeli" + i, voucherCodes: [],
    });
    assert.ok(!uniques.has(order.uniqueNominal), "nominal unik bentrok");
    uniques.add(order.uniqueNominal);
  }
  await assert.rejects(
    store.checkout({ items: [{ id: "b3", qty: 1 }], username: "Pembeli51", voucherCodes: [] }),
    /Slot nominal unik demo sedang penuh/
  );
});

test("kedaluwarsa melepas stok, nominal unik, dan voucher; bukti telat tidak lunas", async () => {
  const store = freshStore();
  const { order, trackingToken } = await store.checkout({
    items: [{ id: "c3", qty: 2 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"],
  });
  assert.equal(store.item("c3").stock, 0);
  store.stagingAdvanceTime(31 * 60 * 1000);
  const after = store.orderById(order.id);
  assert.equal(after.state, "expired");
  assert.equal(store.item("c3").stock, 2);
  await assert.rejects(
    store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" }),
    /Bukti telat tidak otomatis lunas/
  );
  // Voucher bisa dipakai lagi sesudah lepas, total sama masih karantina
  // nominal sehingga nominal uniknya tidak sama dengan pesanan kedaluwarsa.
  const again = await store.checkout({
    items: [{ id: "c3", qty: 1 }], username: "PembeliDemo", voucherCodes: ["HEMATDEMO"],
  });
  assert.notEqual(again.order.total, 30000 - 5000 + order.uniqueNominal);
});

test("upload bukti bukan lunas, tipe file divalidasi, bukti kosong ditolak", async () => {
  const store = freshStore();
  const { order, trackingToken } = await store.checkout({
    items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [],
  });
  await assert.rejects(
    store.uploadProof(trackingToken, { bytes: new Uint8Array(0), contentType: "image/png" }),
    /Belum ada file bukti/
  );
  await assert.rejects(
    store.uploadProof(trackingToken, { bytes: new TextEncoder().encode("bukan gambar"), contentType: "image/png" }),
    /harus gambar/
  );
  const after = await store.uploadProof(trackingToken, { bytes: PNG, contentType: "image/png" });
  assert.equal(after.state, "awaiting_verification"); // menunggu verifikasi, bukan lunas
  assert.notEqual(store.orderById(order.id).state, "verified_queued");
});

test("tracking order lain ditolak, token sendiri membuka status bertahap", async () => {
  const store = freshStore();
  const { trackingToken } = await paidOrder(store);
  await assert.rejects(store.tracking("token-ngawur"), /tidak ketemu/);
  await assert.rejects(store.tracking(""), /tidak ketemu/);
  const view = await store.tracking(trackingToken);
  assert.equal(view.state, "awaiting_verification");
  assert.equal(view.username, "PembeliDemo");
});

test("verifikasi butuh checklist tiga cocok", async () => {
  const store = freshStore();
  const { order } = await paidOrder(store);
  assert.throws(
    () => store.verifyOrder(order.id, { nominalCocok: true, transaksiMasuk: false, usernameCocok: true }),
    /tiga cocok/
  );
  const verified = store.verifyOrder(order.id, { nominalCocok: true, transaksiMasuk: true, usernameCocok: true });
  assert.equal(verified.state, "verified_queued");
});

test("FIFO: yang terverifikasi tertua dikirim dulu, lompat antre ditolak", async () => {
  const store = freshStore();
  const first = await paidOrder(store, "PertamaDemo");
  const second = await paidOrder(store, "KeduaDemo");
  const checklist = { nominalCocok: true, transaksiMasuk: true, usernameCocok: true };
  store.verifyOrder(second.order.id, checklist); // kedua terverifikasi lebih dulu
  store.stagingAdvanceTime(1000);
  store.verifyOrder(first.order.id, checklist);
  assert.throws(() => store.deliverOrder(first.order.id), /FIFO/);
  const delivered = store.deliverOrder(second.order.id);
  assert.equal(delivered.state, "delivered");
  const view = await store.tracking(first.trackingToken);
  assert.equal(view.queuePosition, 1);
});

test("transisi tidak sah ditolak server", async () => {
  const store = freshStore();
  const { order } = await store.checkout({
    items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [],
  });
  // Belum upload bukti, belum terverifikasi: tidak bisa terkirim atau refund.
  assert.throws(() => store.deliverOrder(order.id), /tidak bisa pindah/);
  assert.throws(() => store.requestRefund(order.id), /tidak bisa pindah/);
  assert.throws(
    () => store.verifyOrder(order.id, { nominalCocok: true, transaksiMasuk: true, usernameCocok: true }),
    /tidak bisa pindah/
  );
});

test("batal sebelum terverifikasi melepas stok; refund bertahap sesudah terverifikasi", async () => {
  const store = freshStore();
  const a = await store.checkout({ items: [{ id: "a1", qty: 1 }], username: "PembeliDemo", voucherCodes: [] });
  store.cancelOrder(a.order.id);
  assert.equal(store.item("a1").stock, 5);
  assert.ok(store.orderById(a.order.id).history.length >= 2);

  const b = await paidOrder(store, "RefundDemo");
  store.verifyOrder(b.order.id, { nominalCocok: true, transaksiMasuk: true, usernameCocok: true });
  assert.throws(() => store.cancelOrder(b.order.id), /tidak bisa pindah/);
  store.requestRefund(b.order.id);
  const refunded = store.completeRefund(b.order.id);
  assert.equal(refunded.state, "refunded");
  assert.equal(store.item("a1").stock, 5);
});

test("gacha 7C dua arah: username sama device beda ditolak, username beda device sama ditolak", () => {
  const store = freshStore({ rng: () => 0.5 });
  const claim = store.claimGacha({ username: "PembeliDemo", deviceId: "device-1" });
  assert.equal(claim.tier, "kecil");
  assert.throws(
    () => store.claimGacha({ username: " pembelidemo ", deviceId: "device-2" }),
    /username itu/
  );
  assert.throws(
    () => store.claimGacha({ username: "OrangLain", deviceId: "device-1" }),
    /device ini/
  );
  // Variasi huruf dan spasi tidak memberi klaim ekstra.
  assert.throws(
    () => store.claimGacha({ username: "PEMBELIDEMO", deviceId: "device-3" }),
    /username itu/
  );
});

test("gacha tier server 80/15/5 dan voucher terikat username", async () => {
  const kecil = freshStore({ rng: () => 0.79 }).claimGacha({ username: "PembeliDemo", deviceId: "d1" });
  const sedang = freshStore({ rng: () => 0.8 }).claimGacha({ username: "PembeliDemo", deviceId: "d1" });
  const besar = freshStore({ rng: () => 0.99 }).claimGacha({ username: "PembeliDemo", deviceId: "d1" });
  assert.equal(kecil.tier, "kecil");
  assert.equal(sedang.tier, "sedang");
  assert.equal(besar.tier, "besar");

  const store = freshStore({ rng: () => 0.5 });
  const claim = store.claimGacha({ username: "PembeliDemo", deviceId: "device-1" });
  await assert.rejects(
    store.checkout({ items: [{ id: "a1", qty: 1 }], username: "OrangLain", voucherCodes: [claim.code] }),
    /tidak bisa dipakai/
  );
  const { order } = await store.checkout({
    items: [{ id: "a1", qty: 1 }], username: "pembelidemo", voucherCodes: [claim.code],
  });
  assert.equal(order.discount, claim.amount);
});

test("gacha besok bisa klaim lagi sesudah hari berganti", () => {
  const store = freshStore({ rng: () => 0.5 });
  store.claimGacha({ username: "PembeliDemo", deviceId: "device-1" });
  store.stagingAdvanceTime(25 * 3600 * 1000);
  const again = store.claimGacha({ username: "PembeliDemo", deviceId: "device-1" });
  assert.ok(again.code);
});

test("session admin putus di server saat logout dan kedaluwarsa", async () => {
  const store = freshStore();
  await assert.rejects(store.adminLogin("salah"), /salah/);
  const token = await store.adminLogin("demo-admin-tera");
  assert.equal(await store.adminSession(token), true);
  await store.adminLogout(token);
  assert.equal(await store.adminSession(token), false); // token lama mati

  const token2 = await store.adminLogin("demo-admin-tera");
  store.stagingAdvanceTime(13 * 3600 * 1000); // sesi demo 12 jam
  assert.equal(await store.adminSession(token2), false);
});

test("reset staging mengembalikan katalog demo dan menghapus order", async () => {
  const store = freshStore();
  await store.checkout({ items: [{ id: "a1", qty: 5 }], username: "PembeliDemo", voucherCodes: [] });
  assert.equal(store.item("a1").stock, 0);
  store.stagingReset("reset-data-demo");
  assert.equal(store.item("a1").stock, 5);
  assert.equal(store.adminOrders().length, 0);
});
