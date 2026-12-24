// Inti logika TERA STORE Bab warna (staging demo).
// Semua keputusan uang ada di sini, di server. Browser hanya mengirim niat.
// Penyimpanan lewat adapter KV sinkron: get(k), put(k,v), del(k), list(prefix).
// Di Cloudflare adapter-nya tabel SQLite di Durable Object, di tes adapter Map.

export const ORDER_STATES = [
  "awaiting_payment",      // dibuat, stok tereservasi, menunggu bayar
  "awaiting_verification", // bukti terkirim, menunggu verifikasi admin, belum lunas
  "proof_rejected",        // bukti ditolak admin, pembeli boleh upload ulang dalam batas total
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
  awaiting_verification: ["verified_queued", "cancelled", "expired", "proof_rejected"],
  proof_rejected: ["awaiting_verification", "cancelled", "expired"],
  verified_queued: ["delivered", "refund_pending"],
  refund_pending: ["refunded", "verified_queued"],
  delivered: [],
  expired: [],
  cancelled: [],
  refunded: [],
};

export const STATE_LABELS = {
  awaiting_payment: "menunggu pembayaran",
  awaiting_verification: "menunggu verifikasi admin",
  proof_rejected: "bukti ditolak admin",
  verified_queued: "terverifikasi, antre kirim",
  delivered: "terkirim",
  expired: "kedaluwarsa",
  cancelled: "dibatalkan",
  refund_pending: "refund diajukan",
  refunded: "refund selesai",
};
export const stateLabel = (state) => STATE_LABELS[state] || "status tidak dikenal";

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
  verificationMinutes: 1440,
  flashSaleEnabled: false,
  flashSaleItemId: "",
  flashSalePrice: 0,
  flashSaleStartsAt: 0,
  flashSaleEndsAt: 0,
};

export const NOMINAL_QUARANTINE_MS = 24 * 3600 * 1000;
export const IDEMPOTENCY_TTL_MS = 24 * 3600 * 1000;
export const GACHA_NETWORK_DAILY_MAX = 1;
const SETTING_KEYS = ["paymentMinutes","uniqueNominalMax","voucherDemoCode","voucherDemoAmount","voucherMinSpend","gachaTierAmounts","gachaVoucherExpiryDays","operatingHoursText","sessionHours","verificationMinutes","flashSaleEnabled","flashSaleItemId","flashSalePrice","flashSaleStartsAt","flashSaleEndsAt"];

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
async function sha256Bytes(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Versi sesi diturunkan dari password dengan PBKDF2, jadi rotasi
// password otomatis menggugurkan sesi lama tanpa version bump manual
// dan tanpa menyimpan hash password cepat di record sesi. Nilai yang
// disimpan di sesi adalah hasil turunan lambat yang terpotong, bukan
// password dan bukan hash cepatnya.
export async function derivePasswordVersion(password) {
  if (!password) return "tanpa-password";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode("tera-store-bab-warna-sesi-v1"), iterations: 60000 },
    key, 128
  );
  return "pw-" + [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function timingSafeEqual(a, b) {
  const x = String(a), y = String(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

export function normalizeUsername(raw) {
  return String(raw ?? "").trim().toLowerCase();
}
export function validRobloxUsername(raw) {
  const u = String(raw ?? "").trim();
  return /^[A-Za-z0-9](?:[A-Za-z0-9]|_(?=[A-Za-z0-9])){1,18}[A-Za-z0-9]$/.test(u);
}
function cleanUsername(raw) {
  const u = String(raw ?? "").trim();
  if (!u) throw new StoreError("username_kosong", "Username Roblox masih kosong. Isi dulu supaya item bisa dikirim manual ke akun yang benar.");
  if (!validRobloxUsername(u)) throw new StoreError("username_tidak_sah", "Format username Roblox tidak sah demo. Pakai 3 sampai 20 huruf, angka, atau garis bawah, tanpa spasi dan tanpa garis bawah di awal atau akhir.");
  return u;
}
function intIn(value, min, max, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new StoreError("pengaturan_tidak_sah", label + " demo harus bilangan bulat " + min + " sampai " + max + ".");
  return n;
}

export class Store {
  constructor(kv, opts = {}) {
    this.kv = kv;
    this.rng = opts.rng || Math.random; // bisa disuntik di tes untuk tier gacha
    this.adminPassword = opts.adminPassword || "";
    this.environment = String(opts.environment || "");
    // Staging hanya eksplisit: flag dan nama environment harus dua-duanya
    // staging-demo. Satu flag yang ikut terdeploy tidak cukup.
    this.stagingEnabled = opts.stagingEnabled === true && this.environment === "staging-demo";
    this.passwordVersion = String(opts.passwordVersion || "1");
    this.txDepth = 0;
  }

  // Tulis kritis atomik: adapter boleh menyediakan transaction(), kalau
  // tidak, snapshot seluruh KV dan rollback saat gagal. Di Durable Object
  // adapter SQLite memakai BEGIN IMMEDIATE, jadi multi-tulis tidak setengah.
  tx(fn) {
    if (this.txDepth > 0) return fn();
    this.txDepth += 1;
    try {
      if (typeof this.kv.transaction === "function") return this.kv.transaction(fn);
      const snapshot = this.kv.list("");
      try { return fn(); } catch (err) {
        for (const [key] of this.kv.list("")) this.kv.del(key);
        for (const [key, value] of snapshot) this.kv.put(key, value);
        throw err;
      }
    } finally { this.txDepth -= 1; }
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
    const offset = Number(this.get("staging:timeOffsetMs", 0));
    return Date.now() + (Number.isFinite(offset) ? offset : 0);
  }

  seedIfNeeded() {
    if (this.get("seeded")) return;
    this.put("settings", { ...DEMO_SETTINGS });
    for (const item of DEMO_CATALOG) this.put("item:" + item.id, { ...item });
    // Penanda asal data ditulis server saat seed di environment staging
    // eksplisit. Order atau settings tidak bisa mengklaim dirinya demo
    // untuk membuka reset destruktif.
    if (this.stagingEnabled) this.put("meta:provenance", { kind: "tera-staging-demo-seed", version: 1, seededAt: Date.now() });
    this.put("seeded", true);
  }

  settings() {
    this.seedIfNeeded();
    const stored = this.get("settings") || {};
    const out = { ...DEMO_SETTINGS };
    for (const key of SETTING_KEYS) if (stored[key] !== undefined && stored[key] !== null) out[key] = stored[key];
    // Seed lama yang belum punya jam operasional memakai nilai bawaan,
    // bukan membuat semua patch settings gagal.
    if (!String(out.operatingHoursText || "").trim()) out.operatingHoursText = DEMO_SETTINGS.operatingHoursText;
    if (!out.gachaTierAmounts || typeof out.gachaTierAmounts !== "object") out.gachaTierAmounts = { ...DEMO_SETTINGS.gachaTierAmounts };
    out.demoLabel = "demo";
    return out;
  }

  updateSettings(patch) {
    return this.tx(() => this.updateSettingsInner(patch));
  }
  updateSettingsInner(patch) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new StoreError("pengaturan_tidak_sah", "Pengaturan demo tidak sah.");
    const next = { ...this.settings() };
    for (const key of SETTING_KEYS) if (key in patch && patch[key] !== undefined && patch[key] !== null) next[key] = patch[key];
    next.paymentMinutes = intIn(next.paymentMinutes, 5, 30, "Batas bayar");
    next.uniqueNominalMax = intIn(next.uniqueNominalMax, 1, 50, "Nominal unik maksimal");
    next.verificationMinutes = intIn(next.verificationMinutes, 60, 10080, "Batas verifikasi");
    next.voucherDemoAmount = intIn(next.voucherDemoAmount, 0, 10000000, "Nilai voucher");
    next.voucherMinSpend = intIn(next.voucherMinSpend, 0, 100000000, "Minimum belanja");
    next.gachaVoucherExpiryDays = intIn(next.gachaVoucherExpiryDays, 1, 90, "Masa berlaku voucher gacha");
    next.sessionHours = intIn(next.sessionHours, 1, 72, "Lama sesi admin");
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(String(next.voucherDemoCode))) throw new StoreError("pengaturan_tidak_sah", "Kode voucher demo tidak sah.");
    next.voucherDemoCode = String(next.voucherDemoCode).toUpperCase();
    const tiers = next.gachaTierAmounts || {};
    next.gachaTierAmounts = { kecil: intIn(tiers.kecil,0,10000000,"Hadiah gacha kecil"), sedang: intIn(tiers.sedang,0,10000000,"Hadiah gacha sedang"), besar: intIn(tiers.besar,0,10000000,"Hadiah gacha besar") };
    next.operatingHoursText = String(next.operatingHoursText ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 160);
    if (!next.operatingHoursText) throw new StoreError("pengaturan_tidak_sah", "Jam operasional demo tidak boleh kosong.");
    next.flashSaleEnabled = next.flashSaleEnabled === true;
    next.flashSaleItemId = String(next.flashSaleItemId ?? "");
    next.flashSalePrice = intIn(next.flashSalePrice, 0, 100000000, "Harga flash sale");
    next.flashSaleStartsAt = intIn(next.flashSaleStartsAt, 0, 4102444800000, "Waktu mulai flash sale");
    next.flashSaleEndsAt = intIn(next.flashSaleEndsAt, 0, 4102444800000, "Waktu selesai flash sale");
    if (next.flashSaleEnabled && (!this.item(next.flashSaleItemId) || next.flashSalePrice <= 0 || next.flashSaleEndsAt <= next.flashSaleStartsAt)) {
      throw new StoreError("flash_sale_tidak_sah", "Flash sale demo butuh item yang ada, harga di atas nol, dan waktu selesai sesudah mulai.");
    }
    const before = this.settings();
    this.put("settings", next);
    // Siklus kode voucher demo: mengganti kode mencabut kode lama sebagai
    // tombstone, mengganti nilai atau minimum menyegarkan kode yang sama
    // hanya bila belum pernah dipakai dan tidak terkunci. Voucher used
    // tidak pernah segar lagi, dan kode lama yang dipilih kembali hidup
    // lagi dengan nilai pengaturan terbaru selama belum pernah dipakai.
    const codeChanged = before.voucherDemoCode !== next.voucherDemoCode;
    const termsChanged = before.voucherDemoAmount !== next.voucherDemoAmount || before.voucherMinSpend !== next.voucherMinSpend;
    if (codeChanged) {
      const old = this.get("voucher:" + String(before.voucherDemoCode).toUpperCase());
      if (old && old.demo && old.source !== "gacha" && !old.used) {
        old.revoked = true;
        this.put("voucher:" + old.code, old);
      }
    }
    if (codeChanged || termsChanged) {
      const cur = this.get("voucher:" + next.voucherDemoCode);
      if (cur && cur.demo && cur.source !== "gacha" && !cur.used && !cur.lockedByOrder) {
        cur.amount = next.voucherDemoAmount;
        cur.minSpend = next.voucherMinSpend;
        cur.revoked = false;
        this.put("voucher:" + cur.code, cur);
      }
    }
    return next;
  }
  effectivePrice(item) {
    const s = this.settings(); const now = this.now();
    if (s.flashSaleEnabled && s.flashSaleItemId === item.id && now >= s.flashSaleStartsAt && now < s.flashSaleEndsAt) return s.flashSalePrice;
    return item.price;
  }
  publicCatalog() {
    return this.catalog().filter(i => i.active).map(i => ({ id:i.id, map:i.map, name:i.name, price:this.effectivePrice(i), normalPrice:i.price, flashSale:this.effectivePrice(i)!==i.price, availability:i.stock<=0?"habis":(i.stock<=2?"sedikit":"tersedia"), demo:true }));
  }

  // ---------- katalog ----------
  catalog() {
    this.seedIfNeeded();
    this.sweepExpired();
    return this.list("item:").sort((a, b) => a.id.localeCompare(b.id));
  }

  item(id) { return this.get("item:" + id); }

  updateItem(id, patch) {
    return this.tx(() => this.updateItemInner(id, patch));
  }
  updateItemInner(id, patch) {
    this.seedIfNeeded();
    const item = this.item(id);
    if (!item) throw new StoreError("item_tidak_ada", "Item demo tidak ketemu.", 404);
    if (!patch || typeof patch !== "object") throw new StoreError("item_tidak_sah", "Perubahan item demo tidak sah.");
    if ("name" in patch) item.name = String(patch.name).trim().slice(0,80);
    if ("map" in patch) item.map = String(patch.map).trim().slice(0,40);
    if (!item.name || !item.map) throw new StoreError("item_tidak_sah", "Nama item dan map demo tidak boleh kosong.");
    if ("price" in patch) item.price = intIn(patch.price, 0, 100000000, "Harga item");
    if ("stock" in patch) item.stock = intIn(patch.stock, 0, 1000000, "Stok item");
    if ("active" in patch) item.active = patch.active === true;
    this.put("item:" + id, item);
    return item;
  }

  // ---------- kedaluwarsa ----------
  // Order awaiting_payment yang lewat batas: expired, stok kembali,
  // nominal unik lepas, voucher yang terkunci dilepas.
  sweepExpired() {
    const now = this.now();
    for (const stale of this.list("order:")) {
      const duePayment = stale.state === "awaiting_payment" && now > stale.expiresAt;
      const dueVerify = (stale.state === "awaiting_verification" || stale.state === "proof_rejected") && stale.verificationExpiresAt && now > stale.verificationExpiresAt;
      if (!duePayment && !dueVerify) continue;
      this.tx(() => {
        const order = this.get("order:" + stale.id);
        if (!order) return;
        if (order.state === "awaiting_payment" && now > order.expiresAt) {
          this.releaseReservation(order);
          this.transition(order, "expired", "system", "Lewat batas bayar demo, stok dan nominal unik dilepas.");
          this.put("order:" + order.id, order);
        } else if ((order.state === "awaiting_verification" || order.state === "proof_rejected") && order.verificationExpiresAt && now > order.verificationExpiresAt) {
          this.releaseReservation(order);
          this.transition(order, "expired", "system", "Batas total verifikasi demo lewat tanpa keputusan admin, stok, voucher, dan nominal unik dilepas. Upload ulang tidak memperpanjang batas ini. Bukti yang sudah masuk tidak otomatis lunas, hubungi admin demo.");
          this.put("order:" + order.id, order);
        }
      });
    }
    for (const [key, raw] of this.kv.list("idem:")) {
      const rec = JSON.parse(raw);
      if (rec.expiresAt && now > rec.expiresAt) this.del(key);
    }
    this.cleanupOrphanProofs();
  }

  cleanupOrphanProofs() {
    const referenced = new Set(this.list("order:").map((o) => o.proofId).filter(Boolean));
    for (const [key] of this.kv.list("proof:")) {
      if (!referenced.has(key.slice("proof:".length))) this.del(key);
    }
  }

  quarantineNominal(order) {
    // Total yang sama tidak dipakai ulang selama jendela aman, supaya
    // transfer lama tidak tertukar dengan pesanan baru bernominal sama.
    this.put("nominal:total:" + order.total, { until: this.now() + NOMINAL_QUARANTINE_MS, orderId: order.id });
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
        if (voucher.demo && voucher.source !== "gacha") {
          const st = this.settings();
          if (voucher.code === String(st.voucherDemoCode).toUpperCase()) {
            voucher.amount = st.voucherDemoAmount;
            voucher.minSpend = st.voucherMinSpend;
            voucher.revoked = false;
          } else voucher.revoked = true;
        }
        this.put("voucher:" + order.voucherCode, voucher);
      }
    }
  }

  transition(order, to, actor, note) {
    const allowed = TRANSITIONS[order.state] || [];
    if (!allowed.includes(to)) {
      throw new StoreError(
        "transisi_tidak_sah",
        `Status ${stateLabel(order.state)} tidak bisa pindah ke ${stateLabel(to)}.`,
        409
      );
    }
    order.history.push({ from: order.state, to, actor, note: note || "", at: this.now() });
    order.state = to;
    if (["expired", "cancelled", "refunded", "delivered"].includes(to)) this.quarantineNominal(order);
  }

  // ---------- voucher ----------
  // Voucher demo bawaan dibuat malas dari pengaturan, voucher gacha
  // tersimpan sebagai record sendiri dan terikat username.
  findVoucher(code) {
    const normalized = String(code ?? "").trim().toUpperCase();
    if (!normalized) return null;
    const s = this.settings();
    const isCurrentDemo = normalized === String(s.voucherDemoCode).toUpperCase();
    const stored = this.get("voucher:" + normalized);
    if (stored) {
      if (stored.demo && stored.source !== "gacha") {
        if (!isCurrentDemo) return null; // kode lama tercabut, tombstone tetap disimpan
        if (stored.used) return stored; // used tetap used walau nilai berubah
        if (!stored.lockedByOrder && (stored.revoked || stored.amount !== s.voucherDemoAmount || (stored.minSpend || 0) !== s.voucherMinSpend)) {
          stored.amount = s.voucherDemoAmount;
          stored.minSpend = s.voucherMinSpend;
          stored.revoked = false;
          this.put("voucher:" + normalized, stored);
        }
        return stored.revoked ? null : stored;
      }
      return stored.revoked ? null : stored;
    }
    if (isCurrentDemo) {
      const voucher = {
        code: normalized, amount: s.voucherDemoAmount, minSpend: s.voucherMinSpend,
        boundUsername: null, expiresAt: null, used: false, lockedByOrder: null, demo: true, revoked: false,
      };
      this.put("voucher:" + normalized, voucher);
      return voucher;
    }
    return null;
  }

  validateVoucher(code, subtotal, usernameNorm) {
    // Satu pesan generik untuk semua kegagalan, supaya respons tidak jadi
    // oracle status kode: tidak dikenal, sudah dipakai, tercabut,
    // kedaluwarsa, terkunci, milik username lain, dan minimum belum
    // cukup tidak bisa dibedakan dari luar.
    const fail = () => { throw new StoreError("voucher_tidak_bisa_dipakai", "Voucher demo itu tidak bisa dipakai untuk pesanan ini. Cek lagi kodenya ya."); };
    const voucher = this.findVoucher(code);
    if (!voucher) fail();
    if (voucher.used) fail();
    if (voucher.lockedByOrder) fail();
    if (voucher.expiresAt && this.now() > voucher.expiresAt) fail();
    if (voucher.boundUsername && voucher.boundUsername !== usernameNorm) fail();
    if (subtotal < (voucher.minSpend || 0)) fail();
    return voucher;
  }

  // ---------- checkout ----------
  // items: [{id, qty}] dari browser. Harga, stok, total, voucher, dan
  // nominal unik semua dihitung ulang di server. Satu voucher saja:
  // kalau browser mengirim lebih dari satu kode, ditolak.
  async checkout({ items, username, voucherCodes, idempotencyKey }) {
    // Semua await hash selesai sebelum bagian kritis. Sesudah ini satu
    // transaksi sinkron, jadi request lain tidak menyela cek dan tulis.
    const orderId = "ord_" + randomHex(8);
    const idemKey = String(idempotencyKey ?? "").trim();
    let idemHash = null;
    // Token tracking selalu acak independen entropi tinggi, tidak pernah
    // diturunkan dari kunci idempotency. Server hanya menyimpan hash-nya
    // dan token hanya diterbitkan sekali, pada checkout pertama. Replay
    // idempotency hanya mengembalikan status pesanan tanpa kredensial
    // baru, jadi kunci dan isi pesanan yang diketahui orang lain tidak
    // bisa dipakai menerbitkan token atau mencabut token pembeli sah.
    const trackingToken = randomHex(32);
    if (idemKey) {
      if (!/^[A-Za-z0-9_-]{16,128}$/.test(idemKey)) throw new StoreError("idempotency_tidak_sah", "Kunci checkout demo tidak sah, muat ulang halaman ya.");
      idemHash = await sha256Hex("idem:" + idemKey);
    }
    const trackingHash = await sha256Hex(trackingToken);
    const codesRaw = (Array.isArray(voucherCodes) ? voucherCodes : [voucherCodes])
      .map((c) => String(c ?? "").trim().toUpperCase()).filter(Boolean);
    const payloadHash = await sha256Hex(JSON.stringify({
      items: Array.isArray(items) ? items.map((e) => [String(e?.id ?? ""), Number(e?.qty)]).sort() : items,
      username: normalizeUsername(username), voucherCodes: codesRaw,
    }));
    this.seedIfNeeded();
    this.sweepExpired(); // sweep dulu, replay tidak membaca state basi
    return this.tx(() => {
      if (idemHash) {
        const prior = this.get("idem:" + idemHash);
        if (prior && prior.expiresAt && this.now() <= prior.expiresAt) {
          if (prior.payloadHash !== payloadHash) {
            throw new StoreError("idempotency_payload_beda", "Kunci checkout demo sudah dipakai untuk isi pesanan yang berbeda. Muat ulang halaman untuk pesanan baru ya.", 409);
          }
          const old = this.get("order:" + prior.orderId);
          if (old) {
            return { order: publicOrder(old), trackingToken: null, idempotentReplay: true, serverNow: this.now() };
          }
        }
        if (prior) this.del("idem:" + idemHash);
      }
      const codes = codesRaw;
      if (codes.length > 1) throw new StoreError("voucher_stack", "Satu voucher saja per pesanan, tidak bisa ditumpuk demo.");
      const usernameClean = cleanUsername(username);
      if (!Array.isArray(items) || items.length === 0) throw new StoreError("cart_kosong", "Cart masih kosong demo, tambah item dulu ya.");
      if (items.length > 50) throw new StoreError("cart_terlalu_banyak", "Cart demo maksimal 50 baris, gabungkan item yang sama ya.");
      const merged = new Map();
      for (const entry of items) {
        const id = String(entry?.id ?? "");
        const qty = Number(entry?.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new StoreError("qty_tidak_sah", "Jumlah item demo harus 1 sampai 99.");
        merged.set(id, (merged.get(id) || 0) + qty);
      }
      if (merged.size > 20) throw new StoreError("cart_terlalu_banyak", "Cart demo maksimal 20 item berbeda.");
      const lines = [];
      let subtotal = 0;
      for (const [id, qty] of merged) {
        const item = this.item(id);
        if (!item || !item.active) throw new StoreError("item_tidak_ada", "Ada item demo di cart yang sudah tidak tersedia. Muat ulang katalog ya.");
        if (qty > 99) throw new StoreError("qty_tidak_sah", "Jumlah satu item demo maksimal 99.");
        if (qty > item.stock) throw new StoreError("stok_kurang", `Stok demo ${item.name} tidak cukup untuk ${qty} item. Harga dan stok dicek ulang di server.`);
        const price = this.effectivePrice(item);
        lines.push({ id: item.id, name: item.name, map: item.map, price, qty });
        subtotal += price * qty;
      }
      let discount = 0;
      let voucher = null;
      if (codes.length === 1) {
        voucher = this.validateVoucher(codes[0], subtotal, normalizeUsername(usernameClean));
        discount = Math.min(voucher.amount, subtotal);
      }
      const st = this.settings();
      const now = this.now();
      const pending = this.list("order:").filter((o) => ["awaiting_payment", "awaiting_verification", "proof_rejected"].includes(o.state));
      const usedUniques = new Set(pending.map((o) => o.uniqueNominal));
      const pendingTotals = new Set(pending.map((o) => o.total));
      let unique = null;
      for (let n = 1; n <= st.uniqueNominalMax; n++) {
        if (usedUniques.has(n)) continue;
        const total = subtotal - discount + n;
        if (pendingTotals.has(total)) continue;
        const q = this.get("nominal:total:" + total);
        if (q && now <= q.until) continue; // total sama masih karantina
        unique = n; break;
      }
      if (unique === null) throw new StoreError("nominal_unik_penuh", "Slot nominal unik demo sedang penuh. Coba lagi sebentar lagi ya.", 409);
      const order = {
        id: orderId,
        code: "TERA-" + orderId.slice(4, 10).toUpperCase(),
        username: usernameClean,
        usernameNorm: normalizeUsername(usernameClean),
        items: lines, subtotal, discount,
        voucherCode: voucher ? voucher.code : null,
        uniqueNominal: unique,
        total: subtotal - discount + unique,
        state: "awaiting_payment",
        createdAt: now,
        expiresAt: now + st.paymentMinutes * 60 * 1000,
        verifiedAt: null, deliveredAt: null,
        proofId: null, proofHash: null, proofVersion: 0, proofReviewedHash: null,
        firstProofAt: null, verificationExpiresAt: null,
        trackingHash,
        originEnvironment: this.stagingEnabled ? "staging-demo" : (this.environment || "produksi"),
        history: [{ from: null, to: "awaiting_payment", actor: "buyer", note: "Pesanan demo dibuat, stok tereservasi.", at: now }],
        demo: true,
      };
      for (const line of lines) {
        const item = this.item(line.id);
        item.stock -= line.qty;
        this.put("item:" + item.id, item);
      }
      if (voucher) { voucher.lockedByOrder = orderId; this.put("voucher:" + voucher.code, voucher); }
      this.put("order:" + orderId, order);
      this.put("tracking:" + order.trackingHash, orderId);
      if (idemHash) this.put("idem:" + idemHash, { orderId, payloadHash, at: now, expiresAt: now + IDEMPOTENCY_TTL_MS });
      return { order: publicOrder(order), trackingToken, serverNow: now };
    });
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
    view.serverNow = this.now();
    if (order.state === "verified_queued") {
      const queue = this.fifoQueue();
      view.queuePosition = queue.findIndex((o) => o.id === order.id) + 1;
      view.queueLength = queue.length;
    }
    return view;
  }

  // ---------- bukti bayar ----------
  async uploadProof(token, { bytes, contentType }) {
    const found = await this.orderByTrackingToken(token);
    if (!found) throw new StoreError("tracking_tidak_ketemu", "Kode tracking demo tidak ketemu.", 404);
    if (!bytes || bytes.length === 0) throw new StoreError("bukti_kosong", "Belum ada file bukti yang dipilih demo. Pilih gambar bukti bayar dulu.");
    if (bytes.length > 2 * 1024 * 1024) throw new StoreError("bukti_terlalu_besar", "File bukti demo maksimal 2 MB.");
    const kind = sniffImage(bytes);
    if (!kind) throw new StoreError("bukti_tipe_salah", "File bukti demo harus gambar PNG, JPG, atau WebP.");
    const proofId = "prf_" + randomHex(16);
    const proofHash = await sha256Bytes(bytes);
    const base64 = bytesToBase64(bytes);
    // Sesudah await hash, order dibaca ulang di dalam transaksi. Jadi
    // admin yang menandai reviewed atau menolak bukti di tengah jalan
    // tidak bisa disalip upload yang hash-nya sedang dihitung.
    return this.tx(() => {
      this.sweepExpired();
      const order = this.get("order:" + found.id);
      if (!order) throw new StoreError("tracking_tidak_ketemu", "Kode tracking demo tidak ketemu.", 404);
      if (order.state === "expired") throw new StoreError("order_kedaluwarsa", "Pesanan demo sudah kedaluwarsa. Bukti telat tidak otomatis lunas, hubungi admin demo.", 409);
      if (!["awaiting_payment", "awaiting_verification", "proof_rejected"].includes(order.state)) {
        throw new StoreError("upload_tidak_bisa", "Bukti demo tidak bisa diupload pada status pesanan ini.", 409);
      }
      if (order.state === "awaiting_verification" && order.proofReviewedHash && order.proofReviewedHash === order.proofHash) {
        throw new StoreError("bukti_terkunci", "Bukti demo sudah diperiksa admin dan terkunci. Penggantian harus lewat admin demo.", 409);
      }
      const now = this.now();
      if (order.verificationExpiresAt && now > order.verificationExpiresAt) {
        throw new StoreError("order_kedaluwarsa", "Batas total verifikasi demo sudah lewat. Bukti telat tidak otomatis lunas, hubungi admin demo.", 409);
      }
      const version = (order.proofVersion || 0) + 1;
      // Bukti lama yang tergantikan dihapus di transaksi yang sama,
      // tidak ditinggal jadi record yatim.
      if (order.proofId && order.proofId !== proofId) this.del("proof:" + order.proofId);
      this.put("proof:" + proofId, { id: proofId, orderId: order.id, contentType: kind, hash: proofHash, version, base64, uploadedAt: now, demo: true });
      order.proofId = proofId;
      order.proofHash = proofHash;
      order.proofVersion = version;
      order.proofReviewedHash = null;
      if (!order.firstProofAt) {
        // Batas total dikunci sejak upload pertama. Upload ulang, termasuk
        // sesudah bukti ditolak, tidak pernah memperpanjangnya.
        order.firstProofAt = now;
        order.verificationExpiresAt = now + this.settings().verificationMinutes * 60 * 1000;
      }
      if (order.state === "awaiting_payment" || order.state === "proof_rejected") {
        this.transition(order, "awaiting_verification", "buyer", "Bukti demo terkirim, menunggu verifikasi admin, belum lunas.");
      }
      this.put("order:" + order.id, order);
      return publicOrder(order);
    });
  }

  proof(proofId) { return this.get("proof:" + proofId); }
  // Reviewed hanya dari aksi eksplisit admin, bukan efek membuka file bukti.
  markProofReviewed(proofId) {
    return this.tx(() => {
      const proof = this.proof(proofId);
      if (!proof) return null;
      const order = this.get("order:" + proof.orderId);
      if (!order || order.proofId !== proofId) throw new StoreError("bukti_berubah", "Bukti demo sudah diganti, periksa versi terbaru dulu.", 409);
      order.proofReviewedHash = proof.hash;
      this.put("order:" + order.id, order);
      return proof;
    });
  }
  markOrderProofReviewed(id) {
    const order = this.orderById(id);
    if (!order.proofId) throw new StoreError("bukti_belum_ada", "Belum ada bukti demo untuk diperiksa.", 409);
    this.markProofReviewed(order.proofId);
    return this.orderById(id);
  }
  rejectProof(id, note) {
    return this.tx(() => {
      const order = this.orderById(id);
      this.transition(order, "proof_rejected", "admin", String(note || "Bukti demo ditolak admin, upload ulang bukti yang jelas dalam batas total verifikasi.").slice(0, 200));
      order.proofReviewedHash = null;
      this.put("order:" + order.id, order);
      return order;
    });
  }
  rateLimit(bucket, identity, limit, windowMs) {
    const key = "rate:" + bucket + ":" + String(identity || "anon").slice(0, 80);
    const now = this.now();
    const rec = this.get(key, { start: now, count: 0 });
    if (now - rec.start >= windowMs) { rec.start = now; rec.count = 0; }
    rec.count += 1;
    this.put(key, rec);
    if (rec.count > limit) throw new StoreError("terlalu_cepat", "Terlalu banyak percobaan demo, tunggu sebentar ya.", 429);
  }

  // ---------- admin ----------
  authEpoch() { return Number(this.get("meta:authEpoch", 0)) || 0; }
  revokeAllAdminSessions() {
    return this.tx(() => {
      const epoch = this.authEpoch() + 1;
      this.put("meta:authEpoch", epoch);
      for (const [key] of this.kv.list("session:")) this.del(key);
      return epoch;
    });
  }
  async adminLogin(password) {
    this.seedIfNeeded();
    const given = await sha256Hex("tera-admin-login:" + String(password ?? ""));
    const expected = await sha256Hex("tera-admin-login:" + this.adminPassword);
    if (!this.adminPassword || !timingSafeEqual(given, expected)) throw new StoreError("login_gagal", "Password admin demo salah.", 401);
    const token = randomHex(24);
    const csrfToken = randomHex(24);
    const hash = await sha256Hex(token);
    const csrfHash = await sha256Hex(csrfToken);
    // Sesi tidak menyimpan password atau hash cepatnya. Invalidasi lewat
    // epoch sesi dan versi password turunan PBKDF2 dari password aktif,
    // jadi rotasi password otomatis menggugurkan sesi lama tanpa
    // version bump manual. ADMIN_PASSWORD_VERSION eksplisit tetap bisa
    // dipakai operator untuk memaksa gugur semua sesi.
    this.tx(() => this.put("session:" + hash, {
      createdAt: this.now(),
      expiresAt: this.now() + this.settings().sessionHours * 3600 * 1000,
      authEpoch: this.authEpoch(), passwordVersion: this.passwordVersion, csrfHash,
    }));
    this.lastCsrfToken = csrfToken;
    return token;
  }

  async adminSessionRecord(token) {
    if (!token) return null;
    const hash = await sha256Hex(token);
    const session = this.get("session:" + hash);
    if (!session) return null;
    if (this.now() > session.expiresAt) { this.del("session:" + hash); return null; }
    if (!this.adminPassword || session.authEpoch !== this.authEpoch() || session.passwordVersion !== this.passwordVersion) {
      this.del("session:" + hash); return null;
    }
    return { hash, session };
  }
  async adminSession(token) { return Boolean(await this.adminSessionRecord(token)); }
  async adminCsrfValid(token, csrfToken) {
    const rec = await this.adminSessionRecord(token);
    if (!rec || !csrfToken || !rec.session.csrfHash) return false;
    return timingSafeEqual(await sha256Hex(String(csrfToken)), rec.session.csrfHash);
  }
  // Cek sesi sinkron di dalam transaksi mutasi, sesudah hash dihitung.
  adminSessionAliveSync(sessionHash) {
    const session = sessionHash ? this.get("session:" + sessionHash) : null;
    return Boolean(session && this.now() <= session.expiresAt && session.authEpoch === this.authEpoch() && session.passwordVersion === this.passwordVersion);
  }

  async adminLogout(token) {
    if (!token) return;
    const hash = await sha256Hex(token);
    this.del("session:" + hash);
  }

  adminOrders() {
    this.sweepExpired();
    // Record mentah tidak keluar: tanpa trackingHash, proofHash, proofId,
    // dan usernameNorm. Admin cukup menerima jalur bukti dan status review.
    return this.list("order:").sort((a, b) => a.createdAt - b.createdAt).map((o) => ({
      ...publicOrder(o),
      proofPath: o.proofId ? "/api/admin/proof/" + o.proofId : null,
      proofReviewed: Boolean(o.proofHash && o.proofReviewedHash === o.proofHash),
    }));
  }

  orderById(id) {
    this.sweepExpired();
    const order = this.get("order:" + id);
    if (!order) throw new StoreError("order_tidak_ada", "Pesanan demo tidak ketemu.", 404);
    return order;
  }

  // Checklist tiga cocok: nominal unik, transaksi masuk asli, username.
  // Ketiganya wajib dicentang admin, server menolak kalau kurang.
  verifyOrder(...args) { return this.tx(() => this.verifyOrderInner(...args)); }
  verifyOrderInner(id, checklist) {
    const order = this.orderById(id);
    const c = checklist || {};
    if (!c.nominalCocok || !c.transaksiMasuk || !c.usernameCocok) {
      throw new StoreError("checklist_belum_lengkap", "Verifikasi demo butuh tiga cocok: nominal unik, transaksi masuk, dan username. Lengkapi checklist-nya dulu.");
    }
    if (order.state !== "awaiting_verification") throw new StoreError("transisi_tidak_sah", `Status ${stateLabel(order.state)} tidak bisa pindah ke ${stateLabel("verified_queued")}.`, 409);
    if (!order.proofId || !order.proofHash) throw new StoreError("bukti_belum_ada", "Belum ada bukti demo untuk diverifikasi.", 409);
    if (checklist.proofHash && checklist.proofHash !== order.proofHash) throw new StoreError("bukti_berubah", "Bukti demo berubah sesudah diperiksa, periksa versi terbaru dulu.", 409);
    if (order.proofReviewedHash !== order.proofHash) throw new StoreError("bukti_belum_diperiksa", "Buka bukti demo versi terbaru dulu sebelum verifikasi.", 409);
    this.transition(order, "verified_queued", "admin", "Terverifikasi tiga cocok demo pada bukti versi " + order.proofVersion + ", masuk antre kirim FIFO.");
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

  deliverOrder(...args) { return this.tx(() => this.deliverOrderInner(...args)); }
  deliverOrderInner(id) {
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

  cancelOrder(...args) { return this.tx(() => this.cancelOrderInner(...args)); }
  cancelOrderInner(id, actor = "admin") {
    const order = this.orderById(id);
    this.transition(order, "cancelled", actor, "Dibatalkan demo sebelum terverifikasi, stok dilepas.");
    this.releaseReservation(order);
    this.put("order:" + order.id, order);
    return order;
  }

  requestRefund(...args) { return this.tx(() => this.requestRefundInner(...args)); }
  requestRefundInner(id) {
    const order = this.orderById(id);
    this.transition(order, "refund_pending", "admin", "Refund demo diajukan sesudah terverifikasi, sebelum terkirim.");
    this.put("order:" + order.id, order);
    return order;
  }

  completeRefund(...args) { return this.tx(() => this.completeRefundInner(...args)); }
  completeRefundInner(id) {
    const order = this.orderById(id);
    this.transition(order, "refunded", "admin", "Refund demo selesai diproses manual.");
    this.releaseReservation(order);
    this.put("order:" + order.id, order);
    return order;
  }

  cancelRefund(id) {
    return this.tx(() => {
      const order = this.orderById(id);
      this.transition(order, "verified_queued", "admin", "Pengajuan refund demo dibatalkan, pesanan kembali antre kirim FIFO.");
      this.put("order:" + order.id, order);
      return order;
    });
  }

  deviceCookieSecret() {
    this.seedIfNeeded();
    let secret = this.get("meta:deviceCookieSecret");
    if (!secret || typeof secret !== "string" || secret.length < 32) {
      secret = randomHex(32);
      this.put("meta:deviceCookieSecret", secret);
    }
    return secret;
  }

  // ---------- gacha 7C ----------
  // Satu klaim per username Roblox dan per device per hari (Asia/Jakarta),
  // tanpa login pembeli. Tier ditentukan server: 80 kecil, 15 sedang, 5 besar.
  claimGacha(args) { return this.tx(() => this.claimGachaInner(args)); }
  claimGachaInner({ username, deviceId, networkId }) {
    this.seedIfNeeded();
    const usernameClean = cleanUsername(username);
    if (!deviceId || String(deviceId).length < 2 || String(deviceId).length > 128) throw new StoreError("device_tidak_ada", "Device demo tidak terbaca. Muat ulang halaman ya.");
    const day = jakartaDay(this.now());
    const usernameNorm = normalizeUsername(usernameClean);
    const byUser = this.get(`gacha:user:${day}:${usernameNorm}`);
    const byDevice = this.get(`gacha:device:${day}:${deviceId}`);
    const networkKey = networkId ? `gacha:network:${day}:${String(networkId).slice(0, 80)}` : null;
    const byNetwork = networkKey ? this.get(networkKey, { count: 0 }) : null;
    if (byNetwork && byNetwork.count >= GACHA_NETWORK_DAILY_MAX) {
      throw new StoreError("gacha_batas_jaringan", "Gacha demo dari jaringan ini sudah mencapai batas harian demo. Besok bisa putar lagi demo.", 409);
    }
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
    let code = null;
    for (let attempt = 0; attempt < 20 && !code; attempt++) {
      const candidate = "GACHA-" + randomHex(10).toUpperCase();
      if (!this.get("voucher:" + candidate)) code = candidate;
    }
    if (!code) throw new StoreError("gacha_gagal", "Kode voucher gacha demo gagal dibuat, coba lagi ya.", 500);
    const voucher = {
      code, amount, minSpend: s.voucherMinSpend, boundUsername: usernameNorm,
      expiresAt: this.now() + s.gachaVoucherExpiryDays * 24 * 3600 * 1000,
      used: false, lockedByOrder: null, demo: true, source: "gacha", tier,
    };
    this.put("voucher:" + code, voucher);
    const claim = { day, usernameNorm, deviceId, code, tier, at: this.now() };
    this.put(`gacha:user:${day}:${usernameNorm}`, claim);
    this.put(`gacha:device:${day}:${deviceId}`, claim);
    if (networkKey) this.put(networkKey, { count: byNetwork.count + 1, day });
    return { tier, amount, code, expiresAt: voucher.expiresAt, demo: true };
  }

  // ---------- staging ----------
  // Reset dan jalan pintas waktu hanya dipanggil sesudah sesi admin
  // terverifikasi di lapisan HTTP. Pengunjung biasa tidak punya jalurnya.
  assertDemoData() {
    // Guard memeriksa isi data saat ini, bukan hanya asal seed. Database
    // yang awalnya staging lalu kemudian berisi transaksi dari
    // environment lain tetap menolak reset dan geser waktu: setiap
    // pesanan, bukti, voucher, dan klaim gacha yang ada sekarang harus
    // berlabel demo dan pesanan harus lahir di staging-demo. Pesanan
    // lama tanpa penanda asal environment dianggap bukan demo, aman.
    const provenance = this.get("meta:provenance");
    const orders = this.list("order:");
    const nonDemoOrder = orders.some((o) => o.demo !== true || o.originEnvironment !== "staging-demo");
    const nonDemoProof = this.list("proof:").some((pr) => pr.demo !== true);
    const nonDemoVoucher = this.list("voucher:").some((v) => v.demo !== true);
    const nonDemoGacha = this.list("gacha:").some((g) => g && g.code && !String(g.code).startsWith("GACHA-"));
    if (!this.stagingEnabled || !provenance || provenance.kind !== "tera-staging-demo-seed" || nonDemoOrder || nonDemoProof || nonDemoVoucher || nonDemoGacha) {
      throw new StoreError("staging_data_bukan_demo", "Endpoint staging demo menolak jalan karena environment, asal data, atau isi data saat ini bukan staging demo eksplisit.", 409);
    }
  }
  stagingReset(confirmation) {
    this.assertDemoData();
    if (confirmation !== "reset-data-demo") {
      throw new StoreError("staging_konfirmasi_kurang", "Reset staging demo butuh konfirmasi destruktif eksplisit.", 409);
    }
    return this.tx(() => this.stagingResetInner());
  }
  stagingResetInner() {
    for (const prefix of ["order:", "tracking:", "proof:", "voucher:", "gacha:", "session:", "item:", "idem:", "rate:", "nominal:"]) {
      for (const [key] of this.kv.list(prefix)) this.del(key);
    }
    this.del("seeded"); this.del("settings"); this.del("meta:provenance");
    this.put("staging:timeOffsetMs", 0);
    this.seedIfNeeded();
  }

  stagingAdvanceTime(ms) {
    this.assertDemoData();
    const advance = Number(ms);
    if (!Number.isInteger(advance) || advance < 0 || advance > 31 * 24 * 3600 * 1000) {
      throw new StoreError("geser_waktu_tidak_sah", "Geser waktu staging demo harus bilangan bulat 0 sampai 31 hari dalam milidetik.");
    }
    const current = Number(this.get("staging:timeOffsetMs", 0));
    const offset = (Number.isFinite(current) ? current : 0) + advance;
    if (offset > 366 * 24 * 3600 * 1000) throw new StoreError("geser_waktu_tidak_sah", "Total geser waktu staging demo melewati batas aman, reset data demo dulu.");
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
    deliveredAt: order.deliveredAt, hasProof: Boolean(order.proofId), proofVersion: order.proofVersion || 0, verificationExpiresAt: order.verificationExpiresAt || null,
    history: order.history, demo: true,
  };
}

export function jakartaDay(nowMs) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(nowMs));
  return parts; // YYYY-MM-DD
}

const maxImagePixels = 25 * 1000 * 1000;
const maxImageSide = 8000;
function dimensionsOk(w, h) {
  return Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= maxImageSide && h <= maxImageSide && w * h <= maxImagePixels;
}
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(bytes, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// Validasi struktur gambar sedalam yang bisa dilakukan runtime Worker
// tanpa decoder gambar penuh: PNG diurai per chunk dengan CRC, JPEG
// diurai per marker sampai scan dan EOI, WebP diurai per chunk RIFF.
// Ini menolak header palsu, chunk rusak, dan bom dimensi sebelum file
// disimpan. Decode piksel penuh tidak tersedia di runtime ini, jadi
// bukti tetap disajikan ke admin dengan nosniff dan CSP sandbox.
function sniffImage(bytes) {
  const ascii = (a,b) => String.fromCharCode(...bytes.slice(a,b));
  const be32 = (o) => ((bytes[o] << 24) >>> 0) + (bytes[o+1] << 16) + (bytes[o+2] << 8) + bytes[o+3];
  const be16 = (o) => (bytes[o] << 8) + bytes[o+1];
  const le24 = (o) => bytes[o] + (bytes[o+1] << 8) + (bytes[o+2] << 16);
  const le32 = (o) => (bytes[o] | (bytes[o+1] << 8) | (bytes[o+2] << 16) | (bytes[o+3] << 24)) >>> 0;
  if (bytes.length >= 45 && bytes[0]===0x89 && ascii(1,4)==="PNG") {
    let o = 8, seenIhdr = false, seenIdat = false, dims = null;
    while (o + 12 <= bytes.length) {
      const len = be32(o);
      const type = ascii(o + 4, o + 8);
      if (len > bytes.length || o + 12 + len > bytes.length) return null;
      if (crc32(bytes, o + 4, o + 8 + len) !== be32(o + 8 + len)) return null;
      if (!seenIhdr && type !== "IHDR") return null;
      if (type === "IHDR") {
        if (seenIhdr || len !== 13) return null;
        seenIhdr = true;
        dims = [be32(o + 8), be32(o + 12)];
        if (!dimensionsOk(dims[0], dims[1])) return null;
      }
      if (type === "IDAT") seenIdat = true;
      o += 12 + len;
      if (type === "IEND") {
        return seenIhdr && seenIdat && len === 0 && o === bytes.length ? "image/png" : null;
      }
    }
    return null;
  }
  if (bytes.length >= 4 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[bytes.length-2]===0xff && bytes[bytes.length-1]===0xd9) {
    let o = 2, dims = null;
    while (o + 4 <= bytes.length) {
      if (bytes[o] !== 0xff) return null;
      let marker = bytes[o+1];
      while (marker === 0xff && o + 2 < bytes.length) { o += 1; marker = bytes[o+1]; }
      if (marker === 0xd9) return dims && o + 2 === bytes.length ? "image/jpeg" : null;
      if (marker === 0xda) { // SOS: data scan sampai EOI di akhir file
        if (!dims) return null;
        const len = be16(o+2);
        if (len < 2 || o + 2 + len > bytes.length - 2) return null;
        return "image/jpeg";
      }
      if (marker >= 0xd0 && marker <= 0xd8) { o += 2; continue; }
      const len = be16(o+2);
      if (len < 2 || o + 2 + len > bytes.length) return null;
      if ([0xc0,0xc1,0xc2].includes(marker)) {
        if (len < 8) return null;
        dims = [be16(o+7), be16(o+5)];
        if (!dimensionsOk(dims[0], dims[1])) return null;
      }
      o += 2 + len;
    }
    return null;
  }
  if (bytes.length >= 20 && ascii(0,4)==="RIFF" && ascii(8,12)==="WEBP") {
    if (le32(4) !== bytes.length - 8) return null;
    let o = 12, dims = null, seenImage = false;
    while (o + 8 <= bytes.length) {
      const chunk = ascii(o, o + 4);
      const size = le32(o + 4);
      const data = o + 8;
      if (data + size > bytes.length) return null;
      if (chunk === "VP8X") {
        if (size < 10) return null;
        dims = [le24(data + 4) + 1, le24(data + 7) + 1];
      } else if (chunk === "VP8L") {
        if (size < 5 || bytes[data] !== 0x2f) return null;
        const bits = le32(data + 1);
        dims = [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
        seenImage = true;
      } else if (chunk === "VP8 ") {
        if (size < 10) return null;
        dims = [(bytes[data+6] | (bytes[data+7] << 8)) & 0x3fff, (bytes[data+8] | (bytes[data+9] << 8)) & 0x3fff];
        seenImage = true;
      } else if (chunk === "ANMF" || chunk === "ALPH") {
        seenImage = true;
      }
      o = data + size + (size % 2);
    }
    if (o !== bytes.length && o !== bytes.length + 1) return null;
    return seenImage && dims && dimensionsOk(dims[0], dims[1]) ? "image/webp" : null;
  }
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
    transaction: (fn) => {
      const snapshot = new Map(map);
      try { return fn(); } catch (err) { map.clear(); for (const [k, v] of snapshot) map.set(k, v); throw err; }
    },
  };
}
