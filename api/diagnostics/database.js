import { timingSafeEqual } from "node:crypto";
import { db } from "../../lib/auth.js";

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.end(JSON.stringify(body));
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Method not allowed." });
  }

  const expected = process.env.FINTRAX_MARKET_TEST_TOKEN;
  const supplied = String(req.headers["x-fintrax-test-token"] || "");
  if (!expected || !safeEqual(supplied, expected)) {
    return send(res, 401, { error: "Private diagnostic access is required." });
  }

  const raw = process.env.POSTGRES_URL || "";
  let parsed = null;
  try { parsed = new URL(raw); } catch {}

  const configuration = {
    configured: Boolean(raw),
    validUrl: Boolean(parsed && ["postgres:", "postgresql:"].includes(parsed.protocol)),
    protocol: parsed?.protocol || null,
    port: parsed?.port || "5432 (default)",
    usernameHasProjectRef: /^postgres\.[a-z0-9]+$/i.test(decodeURIComponent(parsed?.username || "")),
    hostLooksLikeSupabasePooler: Boolean(parsed?.hostname.endsWith(".pooler.supabase.com")),
    databaseIsPostgres: parsed?.pathname === "/postgres"
  };

  if (!configuration.configured || !configuration.validUrl) {
    return send(res, 503, {
      ok: false,
      configuration,
      database: "not_tested",
      error: "POSTGRES_URL is missing or is not a valid PostgreSQL URL."
    });
  }

  try {
    await db().query("select 1 as connection_check");
    return send(res, 200, {
      ok: true,
      configuration,
      database: "connected",
      message: "FINTRAX connected successfully to PostgreSQL."
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database error";
    console.error("FINTRAX database diagnostic failed:", message);
    return send(res, 503, {
      ok: false,
      configuration,
      database: "connection_failed",
      error: "PostgreSQL connection failed. Check the private Render logs for the underlying error."
    });
  }
}
