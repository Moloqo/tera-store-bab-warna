// Inti logika TERA STORE Bab warna (staging demo).
// Semua keputusan uang ada di sini, di server. Browser hanya mengirim niat.
// Penyimpanan lewat adapter KV sinkron: get(k), put(k,v), del(k), list(prefix).
// Di Cloudflare adapter-nya tabel SQLite di Durable Object, di tes adapter Map.

export const ORDER_STATES = [
  "awaiting_payment",      // dibuat, stok tereservasi, menunggu bayar
  "awaiting_verification", // bukti terkirim, menunggu verifikasi admin, belum lunas
  "verified_queued",       // terverifikasi tiga cocok, antre kirim FIFO
  "delivered",             // item terkirim manual
  "expired",               // lewat batas bayar
  "cancelled",             // batal sebelum terverifikasi
  "refund_pending",        // refund diajukan sesudah terverifikasi, sebelum terkirim
  "refunded",              // refund selesai manual
];

// Transisi yang sah. Di luar ini server menolak.
export const TRANSITIONS = {
  awaiting_payment: ["awaiting_verification", "expired", "cancelled"],
  awaiting_verification: ["verified_queued", "cancelled"],
  verified_queued: ["delivered", "refund_pending"],
  refund_pending: ["refunded"],
  delivered: [],
  expired: [],
  cancelled: [],
  refunded: [],
};

const DEMO_SETTINGS = {
  // Semua angka di bawah ini demo terlabeli, menunggu angka tuan.
  // Bisa diubah lewat admin, jangan dianggap angka asli.
  demoLabel: "demo",
  paymentMinutes: 30,
  uniqueNominalMax: 50,
  voucherDemoCode: "HEMATDEMO",
  voucherDemoAmount: 5000,
  voucherMinSpend: 0,
  gachaTierAmounts: { kecil: 2000, sedang: 5000, besar: 15000 },
  gachaVoucherExpiryDays: 7,
  operatingHoursText: "Jam operasional demo, menunggu keputusan tuan.",
  sessionHours: 12,
};

const DEMO_CATALOG = [
  { id: "a1", map: "Map A", name: "Item unggulan map A demo", price: 25000, stock: 5, active: true },
  { id: "a2", map: "Map A", name: "Item map A kedua demo", price: 15000, stock: 8, active: true },
  { id: "a3", map: "Map A", name: "Item map A ketiga demo", price: 35000, stock: 0, active: true },
  { id: "b1", map: "Map B", name: "Item map B pertama demo", price: 20000, stock: 6, active: true },
  { id: "b2", map: "Map B", name: "Item map B kedua demo", price: 45000, stock: 3, active: true },
  { id: "b3", map: "Map B", name: "Item map B ketiga demo", price: 12000, stock: 9, active: true },
  { id: "c1", map: "Map C", name: "Item map C pertama demo", price: 30000, stock: 4, active: true },
  { id: "c2", map: "Map C", name: "Item map C kedua demo", price: 18000, stock: 7, active: true },
  { id: "c3", map: "Map C", name: "Item map C ketiga demo", price: 50000, stock: 2, active: true },
];

export class StoreError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normalizeUsername(raw) {
  return String(raw ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export class Store {
  constructor(kv, opts = {}) {
    this.kv = kv;
    this.rng = opts.rng || Math.random; // bisa disuntik di tes untuk tier gacha
    this.adminPassword = opts.adminPassword || "";
  }

  // ---------- penyimpanan ----------
  get(key, fallback = null) {
    const raw = this.kv.get(key);
    return raw == null ? fallback : JSON.parse(raw);
  }
  put(key, value) { this.kv.put(key, JSON.stringify(value)); }
  del(key) { this.kv.del(key); }
  list(prefix) {
    return this.kv.list(prefix).map(([, v]) => JSON.parse(v));
  }

  now() {
    const offset = this.get("staging:timeOffsetMs", 0);
    return Date.now() + offset;
  }

  seedIfNeeded() {
    if (this.get("seeded")) return;
    this.put("settings", { ...DEMO_SETTINGS });
    for (const item of DEMO_CATALOG) this.put("item:" + item.id, { ...item });
    this.put("seeded", true);
  }

  settings() {
    this.seedIfNeeded();
    return this.get("settings");
  }

  updateSettings(patch) {
    const next = { ...this.settings() };
    for (const key of Object.keys(DEMO_SETTINGS)) {
      if (key in patch) next[key] = patch[key];
    }
    this.put("settings", next);
    return next;
  }

  // ---------- katalog ----------
  catalog() {
    this.seedIfNeeded();
    this.sweepExpired();
    return this.list("item:").sort((a, b) => a.id.localeCompare(b.id));
  }

  item(id) { return this.get("item:" + id); }

  updateItem(id, patch) {
    this.seedIfNeeded();
    const item = this.item(id);
    if (!item) throw new StoreError("item_tidak_ada", "Item demo tidak ketemu.", 404);
    for (const key of ["name", "map", "price", "stock", "active"]) {
      if (key in patch) item[key] = patch[key];
    }
    this.put("item:" + id, item);
    return item;
  }

  // ---------- kedaluwarsa ----------
  // Order awaiting_payment yang lewat batas: expired, stok kembali,
  // nominal unik lepas, voucher yang terkunci dilepas.
  sweepExpired() {
    const now = this.now();
    for (const order of this.list("order:")) {
      if (order.state === "awaiting_payment" && now > order.expiresAt) {
        this.releaseReservation(order);
        this.transition(order, "expired", "system", "Lewat batas bayar demo, stok dan nominal unik dilepas.");
        this.put("order:" + order.id, order);
      }
    }
  }

  releaseReservation(order) {
    for (const line of order.items) {
      const item = this.item(line.id);
      if (item) { item.stock += line.qty; this.put("item:" + item.id, item); }
    }
    if (order.voucherCode) {
      const voucher = this.get("voucher:" + order.voucherCode);
      if (voucher && voucher.lockedByOrder === order.id && !voucher.used) {
        voucher.lockedByOrder = null;
        this.put("voucher:" + order.voucherCode, voucher);
      }
    }
  }

  transition(order, to, actor, note) {
    const allowed = TRANSITIONS[order.state] || [];
    if (!allowed.includes(to)) {
      throw new StoreError(
        "transisi_tidak_sah",
        `Status ${order.state} tidak bisa pindah ke ${to}.`,
        409
      );
    }
    order.history.push({ from: order.state, to, actor, note: note || "", at: this.now() });
    order.state = to;
  }

  // ---------- voucher ----------
  // Voucher demo bawaan dibuat malas dari pengaturan, voucher gacha
  // tersimpan sebagai record sendiri dan terikat username.
  findVoucher(code) {
    const normalized = String(code ?? "").trim().toUpperCase();
    if (!normalized) return null;
    const stored = this.get("voucher:" + normalized);
    if (stored) return stored;
    const s = this.settings();
    if (normalized === String(s.voucherDemoCode).toUpperCase()) {
      const voucher = {
        code: normalized, amount: s.voucherDemoAmount, minSpend: s.voucherMinSpend,
        boundUsername: null, expiresAt: null, used: false, lockedByOrder: null, demo: true,
      };
      this.put("voucher:" + normalized, voucher);
      return voucher;
    }
    return null;
  }

  validateVoucher(code, subtotal, usernameNorm) {
    const voucher = this.findVoucher(code);
    if (!voucher) throw new StoreError("voucher_tidak_dikenal", "Kode voucher tidak dikenal demo. Cek lagi tulisannya ya.");
    if (voucher.used) throw new StoreError("voucher_sudah_dipakai", "Voucher demo itu sudah dipakai.");
    if (voucher.lockedByOrder) throw new StoreError("voucher_terkunci", "Voucher demo itu sedang terkunci di pesanan lain.");
    if (voucher.expiresAt && this.now() > voucher.expiresAt) throw new StoreError("voucher_kedaluwarsa", "Voucher demo itu sudah lewat masa berlaku.");
    if (voucher.boundUsername && voucher.boundUsername !== usernameNorm) {
      throw new StoreError("voucher_bukan_milikmu", "Voucher demo itu terikat username Roblox lain.");
    }
    if (subtotal < (voucher.minSpend || 0)) {
      throw new StoreError("voucher_minimum_belum_cukup", "Belanja demo belum mencapai minimum voucher itu.");
    }
    return voucher;
  }

  // ---------- checkout ----------
  // items: [{id, qty}] dari browser. Harga, stok, total, voucher, dan
  // nominal unik semua dihitung ulang di server. Satu voucher saja:
  // kalau browser mengirim lebih dari satu kode, ditolak.
  async checkout({ items, username, voucherCodes }) {
    // Token dan hash dibuat sebelum bagian kritis. Sesudah ini tidak ada
    // await sampai reservasi tertulis, jadi request lain di Durable
    // Object yang sama tidak bisa menyela cek stok dan nominal unik.
    const orderId = "ord_" + randomHex(8);
    const trackingToken = randomHex(24);
    const trackingHash = await sha256Hex(trackingToken);
    this.seedIfNeeded();
    this.sweepExpired();
    const codes = (Array.isArray(voucherCodes) ? voucherCodes : [voucherCodes])
      .map((c) => String(c ?? "").trim()).filter(Boolean);
    if (codes.length > 1) {
      throw new StoreError("voucher_stack", "Satu voucher saja per pesanan, tidak bisa ditumpuk demo.");
    }
    const usernameClean = String(username ?? "").trim().replace(/\s+/g, " ");
    if (!usernameClean) {
      throw new StoreError("username_kosong", "Username Roblox masih kosong. Isi dulu supaya item bisa dikirim manual ke akun yang benar.");
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new StoreError("cart_kosong", "Cart masih kosong demo, tambah item dulu ya.");
    }
    const lines = [];
    let subtotal = 0;
    for (const entry of items) {
      const item = this.item(entry.id);
      const qty = Math.floor(Number(entry.qty));
      if (!item || !item.active) throw new StoreError("item_tidak_ada", "Ada item demo di cart yang sudah tidak tersedia. Muat ulang katalog ya.");
      if (!Number.isFinite(qty) || qty < 1) throw new StoreError("qty_tidak_sah", "Jumlah item demo tidak sah.");
      if (qty > item.stock) {
        throw new StoreError("stok_kurang", `Stok demo ${item.name} tinggal ${item.stock}, cart kamu minta ${qty}. Harga dan stok dicek ulang di server.`);
      }
      lines.push({ id: item.id, name: item.name, map: item.map, price: item.price, qty });
      subtotal += item.price * qty;
    }

    let discount = 0;
    let voucher = null;
    if (codes.length === 1) {
      voucher = this.validateVoucher(codes[0], subtotal, normalizeUsername(usernameClean));
      discount = Math.min(voucher.amount, subtotal);
    }

    const s = this.settings();
    const usedUniques = new Set(
      this.list("order:")
        .filter((o) => o.state === "awaiting_payment" || o.state === "awaiting_verification")
        .map((o) => o.uniqueNominal)
    );
    let unique = null;
    for (let n = 1; n <= s.uniqueNominalMax; n++) {
      if (!usedUniques.has(n)) { unique = n; break; }
    }
    if (unique === null) {
      throw new StoreError("nominal_unik_penuh", "Slot nominal unik demo sedang penuh. Coba lagi sebentar lagi ya.", 409);
    }

    const now = this.now();
    const order = {
      id: orderId,
      code: "TERA-" + orderId.slice(4, 10).toUpperCase(),
      username: usernameClean,
      usernameNorm: normalizeUsername(usernameClean),
      items: lines,
      subtotal,
      discount,
      voucherCode: voucher ? voucher.code : null,
      uniqueNominal: unique,
      total: subtotal - discount + unique,
      state: "awaiting_payment",
      createdAt: now,
      expiresAt: now + s.paymentMinutes * 60 * 1000,
      verifiedAt: null,
      deliveredAt: null,
      proofId: null,
      trackingHash,
      history: [{ from: null, to: "awaiting_payment", actor: "buyer", note: "Pesanan demo dibuat, stok tereservasi.", at: now }],
      demo: true,
    };
    for (const line of lines) {
      const item = this.item(line.id);
      item.stock -= line.qty;
      this.put("item:" + item.id, item);
    }
    if (voucher) {
      voucher.lockedByOrder = orderId;
      this.put("voucher:" + voucher.code, voucher);
    }
    this.put("order:" + orderId, order);
    this.put("tracking:" + order.trackingHash, orderId);
    return { order: publicOrder(order), trackingToken };
  }

  async orderByTrackingToken(token) {
    this.sweepExpired();
    const hash = await sha256Hex(String(token ?? ""));
    const orderId = this.get("tracking:" + hash);
    if (!orderId) return null;
    return this.get("order:" + orderId);
  }

  async tracking(token) {
    const order = await this.orderByTrackingToken(token);
    if (!order) {
      throw new StoreError("tracking_tidak_ketemu", "Kode tracking demo tidak ketemu. Cek lagi token dari halaman checkout ya.", 404);
    }
    const view = publicOrder(order);
    if (order.state === "verified_queued") {
      const queue = this.fifoQueue();
      view.queuePosition = queue.findIndex((o) => o.id === order.id) + 1;
      view.queueLength = queue.length;
    }
    return view;
  }

  // ---------- bukti bayar ----------
  async uploadProof(token, { bytes, contentType }) {
    const order = await this.orderByTrackingToken(token);
    if (!order) throw new StoreError("tracking_tidak_ketemu", "Kode tracking demo tidak ketemu.", 404);
    if (order.state === "expired") {
      throw new StoreError("order_kedaluwarsa", "Pesanan demo sudah kedaluwarsa. Bukti telat tidak otomatis lunas, hubungi admin demo.", 409);
    }
    if (order.state !== "awaiting_payment" && order.state !== "awaiting_verification") {
      throw new StoreError("upload_tidak_bisa", "Bukti demo tidak bisa diupload pada status pesanan ini.", 409);
    }
    if (!bytes || bytes.length === 0) {
      throw new StoreError("bukti_kosong", "Belum ada file bukti yang dipilih demo. Pilih gambar bukti bayar dulu.");
    }
    if (bytes.length > 2 * 1024 * 1024) {
      throw new StoreError("bukti_terlalu_besar", "File bukti demo maksimal 2 MB.");
    }
    const kind = sniffImage(bytes);
    if (!kind) {
      throw new StoreError("bukti_tipe_salah", "File bukti demo harus gambar PNG, JPG, atau WebP.");
    }
    const proofId = "prf_" + randomHex(16); // nama tidak bisa ditebak
    this.put("proof:" + proofId, {
      id: proofId, orderId: order.id, contentType: kind,
      base64: bytesToBase64(bytes), uploadedAt: this.now(), demo: true,
    });
    order.proofId = proofId;
    if (order.state === "awaiting_payment") {
      this.transition(order, "awaiting_verification", "buyer", "Bukti demo terkirim, menunggu verifikasi admin, belum lunas.");
    }
    this.put("order:" + order.id, order);
    return publicOrder(order);
  }

  proof(proofId) { return this.get("proof:" + proofId); }

  // ---------- admin ----------
  async adminLogin(password) {
    this.seedIfNeeded();
    const given = await sha256Hex("tera-admin:" + String(password ?? ""));
    const expected = await sha256Hex("tera-admin:" + this.adminPassword);
    if (!this.adminPassword || given !== expected) {
      throw new StoreError("login_gagal", "Password admin demo salah.", 401);
    }
    const token = randomHex(24);
    const hash = await sha256Hex(token);
    this.put("session:" + hash, {
      createdAt: this.now(),
      expiresAt: this.now() + this.settings().sessionHours * 3600 * 1000,
    });
    return token;
  }

  async adminSession(token) {
    if (!token) return false;
    const hash = await sha256Hex(token);
    const session = this.get("session:" + hash);
    if (!session) return false;
    if (this.now() > session.expiresAt) { this.del("session:" + hash); return false; }
    return true;
  }

  async adminLogout(token) {
    if (!token) return;
    const hash = await sha256Hex(token);
    this.del("session:" + hash); // putus di server, token lama tidak bisa dipakai lagi
  }

  adminOrders() {
    this.sweepExpired();
    return this.list("order:").sort((a, b) => a.createdAt - b.createdAt);
  }

  orderById(id) {
    this.sweepExpired();
    const order = this.get("order:" + id);
    if (!order) throw new StoreError("order_tidak_ada", "Pesanan demo tidak ketemu.", 404);
    return order;
  }

  // Checklist tiga cocok: nominal unik, transaksi masuk asli, username.
  // Ketiganya wajib dicentang admin, server menolak kalau kurang.
  verifyOrder(id, checklist) {
    const order = this.orderById(id);
    const c = checklist || {};
    if (!c.nominalCocok || !c.transaksiMasuk || !c.usernameCocok) {
      throw new StoreError("checklist_belum_lengkap", "Verifikasi demo butuh tiga cocok: nominal unik, transaksi masuk, dan username. Lengkapi checklist-nya dulu.");
    }
    this.transition(order, "verified_queued", "admin", "Terverifikasi tiga cocok demo, masuk antre kirim FIFO.");
    order.verifiedAt = this.now();
    if (order.voucherCode) {
      const voucher = this.get("voucher:" + order.voucherCode);
      if (voucher) { voucher.used = true; voucher.lockedByOrder = null; this.put("voucher:" + voucher.code, voucher); }
    }
    this.put("order:" + order.id, order);
    return order;
  }

  fifoQueue() {
    return this.list("order:")
      .filter((o) => o.state === "verified_queued")
      .sort((a, b) => a.verifiedAt - b.verifiedAt || a.createdAt - b.createdAt);
  }

  deliverOrder(id) {
    const order = this.orderById(id);
    const queue = this.fifoQueue();
    if (order.state === "verified_queued" && queue[0] && queue[0].id !== order.id) {
      throw new StoreError("fifo_bukan_giliran", "Antre kirim FIFO demo: selesaikan pesanan terverifikasi tertua dulu.", 409);
    }
    this.transition(order, "delivered", "admin", "Item terkirim manual demo ke username terkunci.");
    order.deliveredAt = this.now();
    this.put("order:" + order.id, order);
    return order;
  }

  cancelOrder(id, actor = "admin") {
    const order = this.orderById(id);
    this.transition(order, "cancelled", actor, "Dibatalkan demo sebelum terverifikasi, stok dilepas.");
    this.releaseReservation(order);
    this.put("order:" + order.id, order);
    return order;
  }

  requestRefund(id) {
    const order = this.orderById(id);
    this.transition(order, "refund_pending", "admin", "Refund demo diajukan sesudah terverifikasi, sebelum terkirim.");
    this.put("order:" + order.id, order);
    return order;
  }

  completeRefund(id) {
    const order = this.orderById(id);
    this.transition(order, "refunded", "admin", "Refund demo selesai diproses manual.");
    this.releaseReservation(order);
    this.put("order:" + order.id, order);
    return order;
  }

  // ---------- gacha 7C ----------
  // Satu klaim per username Roblox dan per device per hari (Asia/Jakarta),
  // tanpa login pembeli. Tier ditentukan server: 80 kecil, 15 sedang, 5 besar.
  claimGacha({ username, deviceId }) {
    this.seedIfNeeded();
    const usernameClean = String(username ?? "").trim().replace(/\s+/g, " ");
    if (!usernameClean) {
      throw new StoreError("username_kosong", "Username Roblox masih kosong. Klaim gacha demo butuh username dulu.");
    }
    if (!deviceId) throw new StoreError("device_tidak_ada", "Device demo tidak terbaca. Muat ulang halaman ya.");
    const day = jakartaDay(this.now());
    const usernameNorm = normalizeUsername(usernameClean);
    const byUser = this.get(`gacha:user:${day}:${usernameNorm}`);
    const byDevice = this.get(`gacha:device:${day}:${deviceId}`);
    if (byUser) {
      throw new StoreError("gacha_sudah_klaim_username", "Gacha demo hari ini sudah diklaim untuk username itu. Besok bisa putar lagi demo.", 409);
    }
    if (byDevice) {
      throw new StoreError("gacha_sudah_klaim_device", "Gacha demo hari ini sudah diklaim dari device ini. Ganti username saja tidak cukup demo.", 409);
    }
    const roll = this.rng() * 100;
    const tier = roll < 80 ? "kecil" : roll < 95 ? "sedang" : "besar";
    const s = this.settings();
    const amount = s.gachaTierAmounts[tier];
    const code = "GACHA-" + randomHex(4).toUpperCase();
    const voucher = {
      code, amount, minSpend: s.voucherMinSpend, boundUsername: usernameNorm,
      expiresAt: this.now() + s.gachaVoucherExpiryDays * 24 * 3600 * 1000,
      used: false, lockedByOrder: null, demo: true, source: "gacha", tier,
    };
    this.put("voucher:" + code, voucher);
    const claim = { day, usernameNorm, deviceId, code, tier, at: this.now() };
    this.put(`gacha:user:${day}:${usernameNorm}`, claim);
    this.put(`gacha:device:${day}:${deviceId}`, claim);
    return { tier, amount, code, expiresAt: voucher.expiresAt, demo: true };
  }

  // ---------- staging ----------
  // Reset dan jalan pintas waktu hanya dipanggil sesudah sesi admin
  // terverifikasi di lapisan HTTP. Pengunjung biasa tidak punya jalurnya.
  stagingReset() {
    for (const prefix of ["order:", "tracking:", "proof:", "voucher:", "gacha:", "session:", "item:"]) {
      for (const [key] of this.kv.list(prefix)) this.del(key);
    }
    this.del("seeded");
    this.put("staging:timeOffsetMs", 0);
    this.seedIfNeeded();
  }

  stagingAdvanceTime(ms) {
    const offset = this.get("staging:timeOffsetMs", 0) + Number(ms || 0);
    this.put("staging:timeOffsetMs", offset);
    this.sweepExpired();
    return offset;
  }
}

export function publicOrder(order) {
  return {
    id: order.id, code: order.code, username: order.username,
    items: order.items, subtotal: order.subtotal, discount: order.discount,
    voucherCode: order.voucherCode, uniqueNominal: order.uniqueNominal,
    total: order.total, state: order.state, createdAt: order.createdAt,
    expiresAt: order.expiresAt, verifiedAt: order.verifiedAt,
    deliveredAt: order.deliveredAt, hasProof: Boolean(order.proofId),
    history: order.history, demo: true,
  };
}

export function jakartaDay(nowMs) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(nowMs));
  return parts; // YYYY-MM-DD
}

function sniffImage(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Adapter Map untuk tes lokal dan jalan tanpa Cloudflare.
export function mapKv() {
  const map = new Map();
  return {
    get: (k) => (map.has(k) ? map.get(k) : null),
    put: (k, v) => map.set(k, v),
    del: (k) => map.delete(k),
    list: (prefix) => [...map.entries()].filter(([k]) => k.startsWith(prefix)),
  };
}
