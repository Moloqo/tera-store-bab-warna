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

async function readBounded(request, maxBytes, timeoutMs = 10000) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new StoreError("body_terlalu_besar", "Isi permintaan demo terlalu besar.", 413);
  const encoding = (request.headers.get("content-encoding") || "identity").toLowerCase();
  if (encoding !== "identity") throw new StoreError("body_tidak_sah", "Isi permintaan demo dengan encoding terkompresi tidak diterima.", 415);
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new StoreError("body_timeout", "Isi permintaan demo terlalu lama dikirim.", 408)), Math.max(1, deadline - Date.now())); });
    let result;
    try { result = await Promise.race([reader.read(), timeout]); }
    catch (err) { try { await reader.cancel(); } catch {} throw err; }
    finally { clearTimeout(timer); }
    const { done, value } = result;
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

async function readJson(request, maxBytes = 65536, timeoutMs) {
  const buf = await readBounded(request, maxBytes, timeoutMs);
  try { return JSON.parse(new TextDecoder().decode(buf) || "{}"); }
  catch { throw new StoreError("json_tidak_sah", "Isi permintaan demo tidak sah."); }
}

// Identitas rate limit hanya dipercaya bila runtime membuktikan request
// memang lewat Cloudflare (request.cf di Worker). Header cf-connecting-ip
// yang dikirim langsung ke origin atau server lokal bisa dipalsukan dan
// dirotasi, jadi di luar bukti itu semua masuk satu ember bersama yang
// aman. Ember jaringan memakai subnet, bukan satu alamat persis, supaya
// rotasi alamat di jaringan yang sama tidak mereset batas gacha.
export function trustedClientBucket(request, viaCloudflare) {
  if (!viaCloudflare) return "tanpa-cloudflare";
  const ip = String(request.headers.get("cf-connecting-ip") || "").trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip.split(".").slice(0, 3).join(".") + ".0/24";
  if (/^[0-9a-fA-F:]+$/.test(ip) && ip.includes(":")) return ip.toLowerCase().split(":").slice(0, 4).join(":") + "::/64";
  return "tanpa-cloudflare";
}
function clientId(request, viaCloudflare) { return trustedClientBucket(request, viaCloudflare); }

async function networkHash(request, viaCloudflare) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("gacha-network:" + clientId(request, viaCloudflare)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// Urai multipart dari buffer yang sudah dibatasi tanpa menyalin body ke
// Request baru dan tanpa formData yang menduplikasi file di memori.
// Bagian file dikembalikan sebagai view subarray dari buffer asal.
export function parseProofMultipart(raw, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType || "");
  if (!match) throw new StoreError("bukti_tidak_sah", "Form bukti demo tidak sah.");
  const boundary = new TextEncoder().encode("--" + (match[1] || match[2]).trim());
  const headerEnd = new TextEncoder().encode("\r\n\r\n");
  const find = (needle, from) => {
    outer: for (let i = from; i + needle.length <= raw.length; i++) {
      for (let j = 0; j < needle.length; j++) if (raw[i + j] !== needle[j]) continue outer;
      return i;
    }
    return -1;
  };
  let pos = find(boundary, 0);
  let fileBytes = null, token = null, fileType = "";
  while (pos >= 0) {
    let start = pos + boundary.length;
    if (raw[start] === 45 && raw[start + 1] === 45) break;
    if (raw[start] === 13 && raw[start + 1] === 10) start += 2;
    const headEnd = find(headerEnd, start);
    if (headEnd < 0) break;
    const headers = new TextDecoder().decode(raw.subarray(start, headEnd)).toLowerCase();
    const bodyStart = headEnd + 4;
    const next = find(boundary, bodyStart);
    if (next < 2) break;
    const bodyEnd = next - 2; // CRLF sebelum boundary
    const body = raw.subarray(bodyStart, bodyEnd);
    if (headers.includes('name="proof"')) { fileBytes = body; fileType = (/content-type:\s*([^\r\n]+)/.exec(headers) || [])[1] || ""; }
    if (headers.includes('name="trackingtoken"')) token = new TextDecoder().decode(body);
    pos = next;
  }
  return { fileBytes, token, fileType };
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
  const url = new URL(request.url);
  const local = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  // Secure selalu di https dan di host bukan lokal. Http lokal hanya
  // untuk pengembangan di mesin sendiri, cookie produksi tidak pernah
  // dikirim tanpa Secure.
  return url.protocol === "https:" || !local ? "; Secure" : "";
}
function originOk(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

export async function handleRequest(request, store, opts = {}) {
  const viaCloudflare = opts.viaCloudflare === true;
  const bodyTimeoutMs = opts.bodyTimeoutMs;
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
    if (method === "GET" && path === "/admin") {
      const res = html(adminPage(store.stagingEnabled));
      const headers = new Headers(res.headers);
      headers.append("set-cookie", `tera_login_csrf=${randomHex(24)}; Path=/; SameSite=Strict${secure}`);
      return new Response(res.body, { status: res.status, headers });
    }

    if (method === "GET" && path === "/api/catalog") {
      return json({ items: store.publicCatalog(), settings: publicSettings(store), serverNow: store.now(), demo: true });
    }

    if (method === "POST" && path === "/api/checkout") {
      store.rateLimit("checkout", clientId(request, viaCloudflare), 30, 10 * 60 * 1000);
      const body = await readJson(request, 65536, bodyTimeoutMs);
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
      store.rateLimit("upload", clientId(request, viaCloudflare), 30, 10 * 60 * 1000);
      // Body dibaca streaming dengan batas sebelum multipart diurai, jadi
      // kiriman chunked tanpa content-length pun tidak dibuffer tanpa batas.
      const raw = await readBounded(request, 2 * 1024 * 1024 + 65536, bodyTimeoutMs);
      const { fileBytes, token, fileType } = parseProofMultipart(raw, request.headers.get("content-type"));
      if (!fileBytes || fileBytes.length === 0) {
        throw new StoreError("bukti_kosong", "Belum ada file bukti yang dipilih demo. Pilih gambar bukti bayar dulu.");
      }
      if (fileBytes.length > 2 * 1024 * 1024) throw new StoreError("bukti_terlalu_besar", "File bukti demo maksimal 2 MB.", 413);
      const order = await store.uploadProof(token, { bytes: fileBytes, contentType: fileType });
      return json({ order });
    }

    // Token tracking lewat body atau header, tidak lewat query supaya tidak
    // tertinggal di riwayat alamat dan log perantara.
    if (method === "POST" && path === "/api/tracking") {
      store.rateLimit("tracking", clientId(request, viaCloudflare), 60, 10 * 60 * 1000);
      const body = await readJson(request, 65536, bodyTimeoutMs);
      const token = request.headers.get("x-tracking-token") || body.token;
      const order = await store.tracking(token);
      return json({ order: { ...order, stateLabel: stateLabels[order.state] || order.state } });
    }

    if (method === "POST" && path === "/api/gacha") {
      store.rateLimit("gacha", clientId(request, viaCloudflare), 30, 10 * 60 * 1000);
      const body = await readJson(request, 65536, bodyTimeoutMs);
      let deviceId = jar.tera_device;
      const headers = {};
      if (!deviceId || !/^[a-f0-9]{32}$/.test(deviceId)) {
        deviceId = randomHex(16);
        headers["set-cookie"] = `tera_device=${deviceId}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${365 * 24 * 3600}`;
      }
      const result = store.claimGacha({ username: body.username, deviceId, networkId: await networkHash(request, viaCloudflare) });
      return json(result, 201, headers);
    }

    // ---------- admin ----------
    if (method === "POST" && path === "/api/admin/login") {
      store.rateLimit("login", clientId(request, viaCloudflare), 10, 10 * 60 * 1000);
      const loginCsrf = request.headers.get("x-csrf-token") || "";
      if (!originOk(request) || !/^[a-f0-9]{48}$/.test(loginCsrf) || loginCsrf !== jar.tera_login_csrf) {
        throw new StoreError("csrf_tidak_sah", "Token keamanan login admin demo tidak sah, muat ulang halaman admin ya.", 403);
      }
      const body = await readJson(request, 65536, bodyTimeoutMs);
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
      if (isMutation && !originOk(request)) throw new StoreError("csrf_tidak_sah", "Asal permintaan admin demo tidak sah.", 403);
      await requireAdmin({ csrf: isMutation });
      if (method === "GET" && path === "/api/admin/orders") {
        return json({ orders: store.adminOrders(), settings: store.settings(), demo: true });
      }
      if (method === "POST" && path === "/api/admin/sessions/revoke-all") {
        store.revokeAllAdminSessions();
        return json({ ok: true, demo: true });
      }
      if (method === "POST" && path === "/api/admin/settings") {
        const body = await readJson(request, 65536, bodyTimeoutMs);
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
        const body = await readJson(request, 65536, bodyTimeoutMs);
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
        const body = await readJson(request, 65536, bodyTimeoutMs);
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
        const body = await readJson(request, 65536, bodyTimeoutMs);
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
