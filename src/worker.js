// Satu Cloudflare Worker + Durable Object SQLite, pola /white.
// Siap deploy nanti, TIDAK dideploy sekarang. Semua request diteruskan ke
// satu Durable Object supaya reservasi stok dan nominal unik berurutan.
import { Store } from "./core.js";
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
        sql.exec("BEGIN IMMEDIATE");
        try { const out = fn(); sql.exec("COMMIT"); return out; }
        catch (err) { try { sql.exec("ROLLBACK"); } catch {} throw err; }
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
    const store = new Store(this.kv, {
      adminPassword: this.env.ADMIN_PASSWORD || "",
      passwordVersion: this.env.ADMIN_PASSWORD_VERSION || "1",
      environment: this.env.ENVIRONMENT || "",
      stagingEnabled: this.env.STAGING_DEMO === "1",
    });
    // request.cf hanya ada bila request benar-benar lewat Cloudflare,
    // itu bukti asal untuk mempercayai cf-connecting-ip.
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
