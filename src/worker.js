// Satu Cloudflare Worker + Durable Object SQLite, pola /white.
// Siap deploy nanti, TIDAK dideploy sekarang. Semua request diteruskan ke
// satu Durable Object supaya reservasi stok dan nominal unik berurutan.
import { Store, derivePasswordVersion } from "./core.js";
import { handleRequest } from "./app.js";

export class TeraStoreDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sql = state.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)"
    );
    const sql = this.sql;
    this.kv = {
      get(key) {
        const rows = sql.exec("SELECT v FROM kv WHERE k = ?", key).toArray();
        return rows.length ? rows[0].v : null;
      },
      put(key, value) {
        sql.exec(
          "INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
          key, value
        );
      },
      del(key) {
        sql.exec("DELETE FROM kv WHERE k = ?", key);
      },
      transaction(fn) {
        // Runtime Durable Object menolak BEGIN IMMEDIATE eksplisit,
        // terbukti live 25 Des 2026 checkout dan login 500.
        return state.storage.transactionSync(fn);
      },
      list(prefix) {
        return sql
          .exec("SELECT k, v FROM kv WHERE k LIKE ? ORDER BY k", prefix + "%")
          .toArray()
          .map((row) => [row.k, row.v]);
      },
    };
  }

  async fetch(request) {
    // Versi sesi diturunkan dari password aktif dan di-cache di memori
    // Durable Object ini, jadi rotasi secret password otomatis
    // menggugurkan sesi lama. ADMIN_PASSWORD_VERSION eksplisit hanya
    // untuk memaksa gugur sesi tanpa mengganti password.
    if (!this.passwordVersionPromise || this.passwordVersionFor !== (this.env.ADMIN_PASSWORD || "")) {
      this.passwordVersionFor = this.env.ADMIN_PASSWORD || "";
      this.passwordVersionPromise = this.env.ADMIN_PASSWORD_VERSION
        ? Promise.resolve(this.env.ADMIN_PASSWORD_VERSION)
        : derivePasswordVersion(this.passwordVersionFor);
    }
    const store = new Store(this.kv, {
      adminPassword: this.env.ADMIN_PASSWORD || "",
      passwordVersion: await this.passwordVersionPromise,
      environment: this.env.ENVIRONMENT || "",
      stagingEnabled: this.env.STAGING_DEMO === "1",
    });
    // request.cf hanya ada bila request benar-benar lewat Cloudflare,
    // itu bukti asal untuk mempercayai cf-connecting-ip. Catatan jujur:
    // request.cf diteruskan ke Durable Object lewat stub.fetch, perilaku
    // runtime Cloudflare sungguhan belum terbukti karena belum deploy.
    return handleRequest(request, store, { viaCloudflare: Boolean(request.cf && request.cf.colo) });
  }
}

export default {
  async fetch(request, env) {
    const id = env.TERA_STORE.idFromName("tera-store-bab-warna-staging-demo");
    const stub = env.TERA_STORE.get(id);
    return stub.fetch(request);
  },
};
