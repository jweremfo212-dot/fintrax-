import pg from "pg";
import { createHash, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";

const { Pool } = pg;
let pool;
let activeProcess = null;

function getPool() {
  if (!process.env.POSTGRES_URL) throw new Error("Database connection is not configured.");
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.POSTGRES_URL,
      ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
      max: 2,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 5000
    });
  }
  return pool;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Method not allowed." });
  }

  try {
    const supplied = req.headers["x-fintrax-refresh-token"];
    if (typeof supplied !== "string" || supplied.length < 32 || supplied.length > 256) {
      return send(res, 401, { error: "Unauthorized." });
    }

    const suppliedHash = createHash("sha256").update(supplied).digest();
    const result = await getPool().query(
      "select token_hash from private.intelligence_refresh_auth where singleton=true limit 1"
    );
    const storedHex = result.rows[0]?.token_hash;
    if (typeof storedHex !== "string" || !/^[a-f0-9]{64}$/i.test(storedHex)) {
      return send(res, 503, { error: "Refresh authentication is not configured." });
    }
    const storedHash = Buffer.from(storedHex, "hex");
    if (storedHash.length !== suppliedHash.length || !timingSafeEqual(storedHash, suppliedHash)) {
      return send(res, 401, { error: "Unauthorized." });
    }

    if (activeProcess && activeProcess.exitCode === null) {
      return send(res, 202, { ok: true, accepted: true, alreadyRunning: true });
    }

    const child = spawn(process.execPath, ["scripts/run-intelligence-refresh.js"], {
      cwd: process.cwd(),
      env: process.env,
      stdio: "inherit"
    });
    activeProcess = child;
    child.once("error", error => {
      console.error("FINTRAX refresh runner could not start:", error.message);
      if (activeProcess === child) activeProcess = null;
    });
    child.once("exit", (code, signal) => {
      console.log("FINTRAX refresh runner exited:", code, signal || "");
      if (activeProcess === child) activeProcess = null;
    });

    return send(res, 202, { ok: true, accepted: true, alreadyRunning: false });
  } catch (error) {
    console.error("FINTRAX refresh trigger failed:", error instanceof Error ? error.message : "Unknown error");
    return send(res, 503, { error: "Unable to start the intelligence refresh." });
  }
}
