import { createServer } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { api } from "./api.js";
import { database } from "./sqlite.js";

const env = process.env;
const host = env.HOST || "127.0.0.1";
const port = Number(env.PORT || 3000);
const password = env.FOLIO_PASSWORD;
const digest = (s) => createHash("sha256").update(s).digest();
if (!password && !["127.0.0.1", "localhost", "::1"].includes(host))
  throw Error("Set FOLIO_PASSWORD for a non-loopback server.");
const root = fileURLToPath(new URL("../public/", import.meta.url));
const data = env.DATA_DIR || "data";
await mkdir(data, { recursive: true });
const runtime = {
  DB: database(resolve(data, "folio.sqlite")),
  HUGGINGFACEHUB_API_TOKEN: env.HUGGINGFACEHUB_API_TOKEN,
  HF_MODEL: env.HF_MODEL,
};
const mime = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (
      !password &&
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || "")
    ) {
      res.writeHead(403);
      return res.end("Invalid host");
    }
    if (password && url.pathname !== "/api/health") {
      const expected =
        "Basic " + Buffer.from("folio:" + password).toString("base64");
      if (
        !timingSafeEqual(
          digest(req.headers.authorization || ""),
          digest(expected),
        )
      ) {
        res.writeHead(401, {
          "www-authenticate": 'Basic realm="Folio", charset="UTF-8"',
        });
        return res.end("Sign in");
      }
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; worker-src 'self' blob:; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
    );
    if (url.pathname.startsWith("/api/")) {
      const opts = { method: req.method, headers: req.headers };
      if (!["GET", "HEAD"].includes(req.method))
        Object.assign(opts, { body: req, duplex: "half" });
      const response = await api(new Request(url, opts), runtime, "local");
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(Buffer.from(await response.arrayBuffer()));
    }
    const file = resolve(
      root,
      url.pathname === "/" ? "index.html" : "." + url.pathname,
    );
    if (
      !file.startsWith(root) ||
      !mime[extname(file)] ||
      !["GET", "HEAD"].includes(req.method)
    ) {
      res.writeHead(404);
      return res.end("Not found");
    }
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": mime[extname(file)],
      "Cache-Control": "no-cache",
    });
    res.end(body);
  } catch (error) {
    res.writeHead(error.code === "ENOENT" ? 404 : 400);
    res.end("Request unavailable");
  }
});
server.listen(port, host, () =>
  console.log(
    "Folio listening on http://" + host + ":" + server.address().port,
  ),
);
for (const name of ["SIGINT", "SIGTERM"])
  process.once(name, () => server.close(() => runtime.DB.close()));
