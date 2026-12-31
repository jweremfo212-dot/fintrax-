import { db } from "./lib/auth.js";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const mime = {
  ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8", ".mjs":"text/javascript; charset=utf-8",
  ".json":"application/json; charset=utf-8", ".svg":"image/svg+xml",
  ".png":"image/png", ".jpg":"image/jpeg", ".jpeg":"image/jpeg",
  ".webp":"image/webp", ".ico":"image/x-icon", ".woff2":"font/woff2"
};

const apiHandlers = {
  "/api/email": "./api/email.js",
  "/api/diagnostics/database": "./api/diagnostics/database.js",
  "/api/ai-analysis": "./api/ai-analysis.js",
  "/api/company": "./api/company.js",
  "/api/company-profile": "./api/company-profile.js",
  "/api/company-dossier": "./api/company-dossier.js",
  "/api/intelligence/overview": "./api/intelligence-overview.js",
  "/api/intelligence-hub": "./api/intelligence-hub.js",
  "/api/news": "./api/news.js",
  "/api/news-analysis": "./api/news-analysis.js",
  "/api/wealth-tracking": "./api/wealth-tracking.js",
  "/api/billionaire-profile": "./api/billionaire-profile.js",
  "/api/person-wealth-history": "./api/person-wealth-history.js",
  "/api/intelligence/refresh": "./api/intelligence-refresh.js",
  "/api/market-indices": "./api/market-indices.js",
  "/api/market-test": "./api/market-test.js",
  "/api/market": "./api/market.js",
  "/api/daily-prices": "./api/daily-prices.js",
  "/api/private": "./api/private.js",
  "/api/search": "./api/search.js"
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw Object.assign(new Error("Request body too large"), { statusCode: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const raw = Buffer.concat(chunks).toString("utf8");
  const type = String(req.headers["content-type"] || "");
  if (type.includes("application/json")) {
    try { return JSON.parse(raw); } catch { throw Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }); }
  }
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(raw));
  return { raw };
}

async function serveStatic(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { res.writeHead(400).end("Bad request"); return; }
  if (decoded.includes("\\0")) { res.writeHead(400).end("Bad request"); return; }
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const file = resolve(root, relative);
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end("Forbidden"); return; }
  try {
    const info = await stat(file);
    if (!info.isFile()) { res.writeHead(404).end("Not found"); return; }
    let content = await readFile(file);
    if (extname(file).toLowerCase() === ".html" && !["/organization.html","/email-centre.html"].includes(pathname)) {
      const html = content.toString("utf8");
      const tag = '<script src="/assets/analytics.js" defer></script>';
      content = Buffer.from(html.includes("</body>") ? html.replace("</body>", tag + "</body>") : html + tag);
    }
    res.writeHead(200, {
      "Content-Type": mime[extname(file).toLowerCase()] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Cache-Control": extname(file) === ".html" ? "no-cache" : "public, max-age=3600"
    });
    if (req.method === "HEAD") res.end(); else res.end(content);
  } catch { res.writeHead(404, { "Content-Type":"text/plain; charset=utf-8" }).end("Not found"); }
}

async function dispatch(req, res, pathname, url) {
  const authMatch = pathname.match(/^\/api\/auth\/([a-z-]+)\/?$/);
  const emailMatch = pathname.match(/^\/api\/email\/([a-z-]+)\/?$/);
  const analyticsMatch = pathname.match(/^\/api\/analytics\/([a-z-]+)\/?$/);
  let modulePath, query = Object.fromEntries(url.searchParams.entries());
  if (authMatch) {
    modulePath = "./api/auth/[action].js";
    query.action = authMatch[1];
  } else if (emailMatch) {
    modulePath = "./api/email.js";
    query.action = emailMatch[1];
  } else if (analyticsMatch) {
    modulePath = "./api/analytics.js";
    query.action = analyticsMatch[1];
  } else {
    modulePath = apiHandlers[pathname.replace(/\/$/, "")];
  }
  if (!modulePath) return false;

  req.query = query;
  if (req.method !== "GET" && req.method !== "HEAD") req.body = await readBody(req);
  const moduleUrl = pathToFileURL(resolve(root, modulePath)).href;
  const { default: handler } = await import(moduleUrl);
  await handler(req, res);
  if (!res.writableEnded) res.end();
  return true;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://" + (req.headers.host || "localhost"));
    const pathname = url.pathname;
    if (pathname === "/healthz") {
      res.writeHead(200, { "Content-Type":"application/json", "Cache-Control":"no-store" });
      return res.end(JSON.stringify({ ok:true, service:"FINTRAX" }));
    }
    if (pathname.startsWith("/api/")) {
      const handled = await dispatch(req, res, pathname, url);
      if (!handled && !res.writableEnded) res.writeHead(404, { "Content-Type":"application/json" }).end(JSON.stringify({ error:"API route not found." }));
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow:"GET, HEAD" }).end("Method not allowed");
      return;
    }
    await serveStatic(req, res, pathname);
  } catch (error) {
    console.error("FINTRAX request failed:", error instanceof Error ? error.message : "Unknown error");
    if (!res.headersSent) res.writeHead(error.statusCode || 500, { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store" });
    if (!res.writableEnded) res.end(JSON.stringify({ error: error.statusCode === 413 ? "Request body too large." : error.statusCode === 400 ? "Invalid request body." : "FINTRAX encountered an internal error." }));
  }
});

const port = Number(process.env.PORT || 10000);
server.listen(port, "0.0.0.0", () => {
  console.log("FINTRAX listening on port " + port);
  db().query("select 1")
    .then(() => console.info("FINTRAX database warm-up completed."))
    .catch(error => console.error("FINTRAX database warm-up failed:", error instanceof Error ? error.message : "unknown"));
  if (process.env.TITAN_SELF_TEST === "1" && process.env.TITAN_SERVICE_TOKEN) {
    const titanBaseValue = process.env.TITAN_API_URL || "https://titan-3dey.onrender.com";
    const titanBase = titanBaseValue.endsWith("/") ? titanBaseValue.slice(0, -1) : titanBaseValue;
    fetch(titanBase + "/api/internal/fintrax/news-brief", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-titan-service-token": process.env.TITAN_SERVICE_TOKEN },
      body: JSON.stringify({
        title: "FINTRAX and TITAN internal integration check",
        source: "FINTRAX internal smoke test",
        excerpt: "This is a private service connectivity test, not a public news report. Return a short confirmation that the source material is insufficient for a real news article.",
        url: "https://fintrax-zfue.onrender.com/news.html"
      }),
      signal: AbortSignal.timeout(65000)
    }).then(async response => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.analysis) throw new Error("TITAN integration returned HTTP " + response.status);
      console.info("FINTRAX TITAN integration smoke test succeeded:", JSON.stringify({ provider: result.provider, model: result.model }));
    }).catch(error => console.error("FINTRAX TITAN integration smoke test failed:", error instanceof Error ? error.message : "unknown"));
  }
});
