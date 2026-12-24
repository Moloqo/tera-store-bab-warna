// Jalan lokal tanpa Cloudflare, data demo di memori proses ini saja.
// Produksi staging nanti memakai Worker + Durable Object SQLite.
import { createServer } from "node:http";
import { Store, mapKv } from "./core.js";
import { handleRequest } from "./app.js";

const store = new Store(mapKv(), {
  adminPassword: process.env.ADMIN_PASSWORD || "",
  stagingEnabled: process.env.STAGING_DEMO === "1",
});
const port = Number(process.env.PORT || 8787);

createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
  });
  const response = await handleRequest(request, store);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, "127.0.0.1", () => {
  console.log(`Staging demo lokal di http://127.0.0.1:${port}/ (admin demo di /admin)`);
});
