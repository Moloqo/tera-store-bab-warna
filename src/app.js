// Lapisan HTTP. Dipakai Worker (lewat Durable Object) dan tes lokal.
import { StoreError, publicOrder, base64ToBytes } from "./core.js";
import { storePage, adminPage } from "./pages.js";

const stateLabels = {
  awaiting_payment: "menunggu pembayaran QRIS demo",
  awaiting_verification: "menunggu verifikasi admin demo, belum lunas",
  verified_queued: "terverifikasi demo, antre kirim FIFO",
  delivered: "terkirim manual demo",
  expired: "kedaluwarsa demo",
  cancelled: "dibatalkan demo",
  refund_pending: "refund demo diajukan",
  refunded: "refund demo selesai",
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function html(body) {
  return new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'" },
  });
}
async function readJson(request, maxBytes = 65536) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new StoreError("body_terlalu_besar", "Isi permintaan demo terlalu besar.", 413);
  if (!request.body) return {};
  const reader = request.body.getReader(); const chunks = []; let total = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length;
    if (total > maxBytes) { await reader.cancel(); throw new StoreError("body_terlalu_besar", "Isi permintaan demo terlalu besar.", 413); }
    chunks.push(value); }
  const buf = new Uint8Array(total); let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  try { return JSON.parse(new TextDecoder().decode(buf) || "{}"); }
  catch { throw new StoreError("json_tidak_sah", "Isi permintaan demo tidak sah."); }
}
function clientId(request) {
  return request.headers.get("cf-connecting-ip") || (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "anon";
}

function cookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k) out[k] = rest.join("=");
  }
  return out;
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handleRequest(request, store) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const jar = cookies(request);

  try {
    // Halaman toko, URL bersih tanpa tanda pagar.
    if (method === "GET" && ["/", "/katalog", "/keranjang", "/checkout", "/lacak", "/gacha"].includes(path)) {
      return html(storePage());
    }
    // Admin rute terpisah sungguhan, tidak ditautkan dari toko.
    if (method === "GET" && path === "/admin") return html(adminPage(store.stagingEnabled));

    if (method === "GET" && path === "/api/catalog") {
      return json({ items: store.publicCatalog(), settings: publicSettings(store), demo: true });
    }

    if (method === "POST" && path === "/api/checkout") {
      store.rateLimit("checkout", clientId(request), 30, 10*60*1000);
      const body = await readJson(request);
      const result = await store.checkout({
        items: body.items,
        username: body.username,
        voucherCodes: body.voucherCodes ?? body.voucherCode,
        idempotencyKey: body.idempotencyKey || request.headers.get("idempotency-key"),
      });
      return json(result, 201);
    }

    if (method === "POST" && path === "/api/proof") {
      store.rateLimit("upload", clientId(request), 30, 10*60*1000);
      if (Number(request.headers.get("content-length") || 0) > 2*1024*1024 + 65536) throw new StoreError("bukti_terlalu_besar", "File bukti demo maksimal 2 MB.", 413);
      const form = await request.formData();
      const file = form.get("proof");
      const token = form.get("trackingToken");
      if (!file || typeof file === "string" || file.size === 0) {
        throw new StoreError("bukti_kosong", "Belum ada file bukti yang dipilih demo. Pilih gambar bukti bayar dulu.");
      }
      if (file.size > 2*1024*1024) throw new StoreError("bukti_terlalu_besar", "File bukti demo maksimal 2 MB.", 413);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const order = await store.uploadProof(token, { bytes, contentType: file.type });
      return json({ order });
    }

    if (method === "GET" && path === "/api/tracking") {
      const order = await store.tracking(url.searchParams.get("token"));
      return json({ order: { ...order, stateLabel: stateLabels[order.state] || order.state } });
    }

    if (method === "POST" && path === "/api/gacha") {
      store.rateLimit("gacha", clientId(request), 30, 10*60*1000);
      const body = await readJson(request);
      let deviceId = jar.tera_device;
      const headers = {};
      if (!deviceId) {
        deviceId = randomHex(16);
        headers["set-cookie"] = `tera_device=${deviceId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 24 * 3600}`;
      }
      const result = store.claimGacha({ username: body.username, deviceId });
      return json(result, 201, headers);
    }

    // ---------- admin ----------
    if (method === "POST" && path === "/api/admin/login") {
      store.rateLimit("login", clientId(request), 10, 10*60*1000);
      const body = await readJson(request);
      const token = await store.adminLogin(body.password);
      return json({ ok: true, demo: true }, 200, {
        "set-cookie": `tera_admin=${token}; Path=/; HttpOnly; SameSite=Lax`,
      });
    }
    if (method === "POST" && path === "/api/admin/logout") {
      await store.adminLogout(jar.tera_admin);
      return json({ ok: true }, 200, {
        "set-cookie": "tera_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
      });
    }

    if (path.startsWith("/api/admin/")) {
      if (!(await store.adminSession(jar.tera_admin))) {
        throw new StoreError("belum_login", "Masuk admin demo dulu ya.", 401);
      }
      if (method === "GET" && path === "/api/admin/orders") {
        return json({ orders: store.adminOrders(), settings: store.settings(), demo: true });
      }
      if (method === "POST" && path === "/api/admin/settings") {
        return json({ settings: store.updateSettings(await readJson(request)) });
      }
      if (method === "POST" && path === "/api/admin/staging/reset") {
        if (!store.stagingEnabled) throw new StoreError("rute_tidak_ada", "Rute demo tidak ketemu.", 404);
        store.stagingReset();
        return json({ ok: true, demo: true });
      }
      if (method === "POST" && path === "/api/admin/staging/time") {
        if (!store.stagingEnabled) throw new StoreError("rute_tidak_ada", "Rute demo tidak ketemu.", 404);
        const body = await readJson(request);
        return json({ offsetMs: store.stagingAdvanceTime(body.advanceMs), demo: true });
      }
      const proofMatch = path.match(/^\/api\/admin\/proof\/(prf_[a-f0-9]+)$/);
      if (method === "GET" && proofMatch) {
        const proof = store.markProofReviewed(proofMatch[1]);
        if (!proof) throw new StoreError("bukti_tidak_ada", "Bukti demo tidak ketemu.", 404);
        return new Response(base64ToBytes(proof.base64), {
          headers: { "content-type": proof.contentType, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "content-disposition": "inline; filename=bukti-demo" },
        });
      }
      const orderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)\/(verify|deliver|cancel|refund|refunded)$/);
      if (method === "POST" && orderMatch) {
        const [, id, action] = orderMatch;
        let order;
        if (action === "verify") order = store.verifyOrder(id, (await readJson(request)).checklist);
        else if (action === "deliver") order = store.deliverOrder(id);
        else if (action === "cancel") order = store.cancelOrder(id);
        else if (action === "refund") order = store.requestRefund(id);
        else order = store.completeRefund(id);
        return json({ order: publicOrder(order) });
      }
      const itemMatch = path.match(/^\/api\/admin\/items\/([^/]+)$/);
      if (method === "POST" && itemMatch) {
        return json({ item: store.updateItem(itemMatch[1], await readJson(request)) });
      }
    }

    return json({ code: "rute_tidak_ada", message: "Rute demo tidak ketemu." }, 404);
  } catch (err) {
    if (err instanceof StoreError) {
      return json({ code: err.code, message: err.message }, err.status);
    }
    return json({ code: "gagal_server", message: "Ada yang gagal di server demo." }, 500);
  }
}

function publicSettings(store) {
  const s = store.settings();
  return {
    demo: true,
    paymentMinutes: s.paymentMinutes,
    uniqueNominalMax: s.uniqueNominalMax,
    operatingHoursText: s.operatingHoursText,
  };
}
