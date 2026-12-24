// Lapisan HTTP. Dipakai Worker (lewat Durable Object) dan tes lokal.
import { StoreError, publicOrder, base64ToBytes } from "./core.js";
import { storePage, adminPage } from "./pages.js";

const stateLabels = {
  awaiting_payment: "menunggu pembayaran QRIS demo",
  awaiting_verification: "menunggu verifikasi admin demo, belum lunas",
  proof_rejected: "bukti demo ditolak admin, upload ulang dalam batas total verifikasi",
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
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

function html(body) {
  return new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'" },
  });
}

async function readBounded(request, maxBytes) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new StoreError("body_terlalu_besar", "Isi permintaan demo terlalu besar.", 413);
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new StoreError("body_terlalu_besar", "Isi permintaan demo terlalu besar.", 413);
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  return buf;
}

async function readJson(request, maxBytes = 65536) {
  const buf = await readBounded(request, maxBytes);
  try { return JSON.parse(new TextDecoder().decode(buf) || "{}"); }
  catch { throw new StoreError("json_tidak_sah", "Isi permintaan demo tidak sah."); }
}

// Identitas rate limit hanya dari header yang dipasang Cloudflare sendiri.
// X-Forwarded-For dari pengunjung tidak dipercaya karena bisa dipalsukan.
// Di luar Cloudflare semua masuk satu ember lokal yang aman, bukan ember
// per header palsu.
function clientId(request) {
  return request.headers.get("cf-connecting-ip") || "lokal-tanpa-cloudflare";
}

async function networkHash(request) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("gacha-network:" + clientId(request)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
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

function secureAttr(request) {
  return new URL(request.url).protocol === "https:" ? "; Secure" : "";
}

export async function handleRequest(request, store) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const jar = cookies(request);
  const secure = secureAttr(request);

  async function requireAdmin({ csrf = false } = {}) {
    const rec = await store.adminSessionRecord(jar.tera_admin);
    if (!rec) throw new StoreError("belum_login", "Masuk admin demo dulu ya.", 401);
    if (csrf) {
      const header = request.headers.get("x-csrf-token") || "";
      if (!header || header !== jar.tera_csrf || !(await store.adminCsrfValid(jar.tera_admin, header))) {
        throw new StoreError("csrf_tidak_sah", "Token keamanan admin demo tidak sah, muat ulang halaman admin ya.", 403);
      }
    }
    return rec;
  }

  try {
    if (method === "GET" && ["/", "/katalog", "/keranjang", "/checkout", "/lacak", "/gacha"].includes(path)) {
      return html(storePage());
    }
    if (method === "GET" && path === "/admin") return html(adminPage(store.stagingEnabled));

    if (method === "GET" && path === "/api/catalog") {
      return json({ items: store.publicCatalog(), settings: publicSettings(store), demo: true });
    }

    if (method === "POST" && path === "/api/checkout") {
      store.rateLimit("checkout", clientId(request), 30, 10 * 60 * 1000);
      const body = await readJson(request);
      const idempotencyKey = body.idempotencyKey || request.headers.get("idempotency-key");
      if (!idempotencyKey) {
        throw new StoreError("idempotency_wajib", "Checkout demo wajib memakai kunci idempotency, muat ulang halaman ya.");
      }
      const result = await store.checkout({
        items: body.items,
        username: body.username,
        voucherCodes: body.voucherCodes ?? body.voucherCode,
        idempotencyKey,
      });
      return json(result, 201);
    }

    if (method === "POST" && path === "/api/proof") {
      store.rateLimit("upload", clientId(request), 30, 10 * 60 * 1000);
      // Body dibaca streaming dengan batas sebelum multipart diurai, jadi
      // kiriman chunked tanpa content-length pun tidak dibuffer tanpa batas.
      const raw = await readBounded(request, 2 * 1024 * 1024 + 65536);
      const parsed = new Request(request.url, { method: "POST", headers: request.headers, body: raw });
      let form;
      try { form = await parsed.formData(); }
      catch { throw new StoreError("bukti_tidak_sah", "Form bukti demo tidak sah."); }
      const file = form.get("proof");
      const token = form.get("trackingToken");
      if (!file || typeof file === "string" || file.size === 0) {
        throw new StoreError("bukti_kosong", "Belum ada file bukti yang dipilih demo. Pilih gambar bukti bayar dulu.");
      }
      if (file.size > 2 * 1024 * 1024) throw new StoreError("bukti_terlalu_besar", "File bukti demo maksimal 2 MB.", 413);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const order = await store.uploadProof(token, { bytes, contentType: file.type });
      return json({ order });
    }

    // Token tracking lewat body atau header, tidak lewat query supaya tidak
    // tertinggal di riwayat alamat dan log perantara.
    if (method === "POST" && path === "/api/tracking") {
      store.rateLimit("tracking", clientId(request), 60, 10 * 60 * 1000);
      const body = await readJson(request);
      const token = request.headers.get("x-tracking-token") || body.token;
      const order = await store.tracking(token);
      return json({ order: { ...order, stateLabel: stateLabels[order.state] || order.state } });
    }

    if (method === "POST" && path === "/api/gacha") {
      store.rateLimit("gacha", clientId(request), 30, 10 * 60 * 1000);
      const body = await readJson(request);
      let deviceId = jar.tera_device;
      const headers = {};
      if (!deviceId || !/^[a-f0-9]{32}$/.test(deviceId)) {
        deviceId = randomHex(16);
        headers["set-cookie"] = `tera_device=${deviceId}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${365 * 24 * 3600}`;
      }
      const result = store.claimGacha({ username: body.username, deviceId, networkId: await networkHash(request) });
      return json(result, 201, headers);
    }

    // ---------- admin ----------
    if (method === "POST" && path === "/api/admin/login") {
      store.rateLimit("login", clientId(request), 10, 10 * 60 * 1000);
      const body = await readJson(request);
      const token = await store.adminLogin(body.password);
      const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      headers.append("set-cookie", `tera_admin=${token}; Path=/; HttpOnly; SameSite=Strict${secure}`);
      headers.append("set-cookie", `tera_csrf=${store.lastCsrfToken}; Path=/; SameSite=Strict${secure}`);
      return new Response(JSON.stringify({ ok: true, demo: true }), { status: 200, headers });
    }
    if (method === "POST" && path === "/api/admin/logout") {
      if (jar.tera_admin) await requireAdmin({ csrf: true });
      await store.adminLogout(jar.tera_admin);
      const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      headers.append("set-cookie", `tera_admin=; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=0`);
      headers.append("set-cookie", `tera_csrf=; Path=/; SameSite=Strict${secure}; Max-Age=0`);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    if (path.startsWith("/api/admin/")) {
      const isMutation = method !== "GET";
      await requireAdmin({ csrf: isMutation });
      if (method === "GET" && path === "/api/admin/orders") {
        return json({ orders: store.adminOrders(), settings: store.settings(), demo: true });
      }
      if (method === "POST" && path === "/api/admin/settings") {
        const body = await readJson(request);
        await requireAdmin({ csrf: true }); // cek ulang sesudah body dibaca
        return json({ settings: store.updateSettings(body) });
      }
      if (method === "POST" && path === "/api/admin/staging/reset") {
        if (!store.stagingEnabled) throw new StoreError("rute_tidak_ada", "Rute demo tidak ketemu.", 404);
        store.stagingReset();
        return json({ ok: true, demo: true });
      }
      if (method === "POST" && path === "/api/admin/staging/time") {
        if (!store.stagingEnabled) throw new StoreError("rute_tidak_ada", "Rute demo tidak ketemu.", 404);
        const body = await readJson(request);
        await requireAdmin({ csrf: true });
        return json({ offsetMs: store.stagingAdvanceTime(body.advanceMs), demo: true });
      }
      const proofMatch = path.match(/^\/api\/admin\/proof\/(prf_[a-f0-9]+)$/);
      if (method === "GET" && proofMatch) {
        // Membuka bukti tidak lagi menandai reviewed. Reviewed hanya dari
        // tombol eksplisit admin di bawah.
        const proof = store.proof(proofMatch[1]);
        if (!proof) throw new StoreError("bukti_tidak_ada", "Bukti demo tidak ketemu.", 404);
        return new Response(base64ToBytes(proof.base64), {
          headers: { "content-type": proof.contentType, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "content-disposition": "inline; filename=bukti-demo" },
        });
      }
      const orderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)\/(verify|deliver|cancel|refund|refunded|refund-cancel|proof-reviewed|proof-reject)$/);
      if (method === "POST" && orderMatch) {
        const [, id, action] = orderMatch;
        const body = await readJson(request);
        await requireAdmin({ csrf: true });
        let order;
        if (action === "verify") order = store.verifyOrder(id, body.checklist);
        else if (action === "deliver") order = store.deliverOrder(id);
        else if (action === "cancel") order = store.cancelOrder(id);
        else if (action === "refund") order = store.requestRefund(id);
        else if (action === "refunded") order = store.completeRefund(id);
        else if (action === "refund-cancel") order = store.cancelRefund(id);
        else if (action === "proof-reviewed") order = store.markOrderProofReviewed(id);
        else order = store.rejectProof(id, body.note);
        return json({ order: publicOrder(order) });
      }
      const itemMatch = path.match(/^\/api\/admin\/items\/([^/]+)$/);
      if (method === "POST" && itemMatch) {
        const body = await readJson(request);
        await requireAdmin({ csrf: true });
        return json({ item: store.updateItem(itemMatch[1], body) });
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
