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
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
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
    if (method === "GET" && path === "/admin") return html(adminPage());

    if (method === "GET" && path === "/api/catalog") {
      return json({ items: store.catalog(), settings: publicSettings(store), demo: true });
    }

    if (method === "POST" && path === "/api/checkout") {
      const body = await request.json();
      const result = await store.checkout({
        items: body.items,
        username: body.username,
        voucherCodes: body.voucherCodes ?? body.voucherCode,
      });
      return json(result, 201);
    }

    if (method === "POST" && path === "/api/proof") {
      const form = await request.formData();
      const file = form.get("proof");
      const token = form.get("trackingToken");
      if (!file || typeof file === "string" || file.size === 0) {
        throw new StoreError("bukti_kosong", "Belum ada file bukti yang dipilih demo. Pilih gambar bukti bayar dulu.");
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const order = await store.uploadProof(token, { bytes, contentType: file.type });
      return json({ order });
    }

    if (method === "GET" && path === "/api/tracking") {
      const order = await store.tracking(url.searchParams.get("token"));
      return json({ order: { ...order, stateLabel: stateLabels[order.state] || order.state } });
    }

    if (method === "POST" && path === "/api/gacha") {
      const body = await request.json();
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
      const body = await request.json();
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
        return json({ settings: store.updateSettings(await request.json()) });
      }
      if (method === "POST" && path === "/api/admin/staging/reset") {
        store.stagingReset();
        return json({ ok: true, demo: true });
      }
      if (method === "POST" && path === "/api/admin/staging/time") {
        const body = await request.json();
        return json({ offsetMs: store.stagingAdvanceTime(body.advanceMs), demo: true });
      }
      const proofMatch = path.match(/^\/api\/admin\/proof\/(prf_[a-f0-9]+)$/);
      if (method === "GET" && proofMatch) {
        const proof = store.proof(proofMatch[1]);
        if (!proof) throw new StoreError("bukti_tidak_ada", "Bukti demo tidak ketemu.", 404);
        return new Response(base64ToBytes(proof.base64), {
          headers: { "content-type": proof.contentType, "cache-control": "no-store" },
        });
      }
      const orderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)\/(verify|deliver|cancel|refund|refunded)$/);
      if (method === "POST" && orderMatch) {
        const [, id, action] = orderMatch;
        let order;
        if (action === "verify") order = store.verifyOrder(id, (await request.json()).checklist);
        else if (action === "deliver") order = store.deliverOrder(id);
        else if (action === "cancel") order = store.cancelOrder(id);
        else if (action === "refund") order = store.requestRefund(id);
        else order = store.completeRefund(id);
        return json({ order: publicOrder(order) });
      }
      const itemMatch = path.match(/^\/api\/admin\/items\/([^/]+)$/);
      if (method === "POST" && itemMatch) {
        return json({ item: store.updateItem(itemMatch[1], await request.json()) });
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
