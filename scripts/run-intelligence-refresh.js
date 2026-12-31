import pg from "pg";
import { spawn } from "node:child_process";

const { Pool } = pg;
const databaseUrl = process.env.POSTGRES_URL;
if (!databaseUrl) throw new Error("POSTGRES_URL is required.");

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
  max: 1,
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 5000
});

const lockId = "728194602431";
const scripts = [
  "scripts/ingest-billionaire-net-worth.js",
  "scripts/ingest-sec-directory.js",
  "scripts/ingest-daily-closing-prices.js",
  "scripts/ingest-gleif-registry.js",
  "scripts/ingest-gleif-parent-relationships.js",
  "scripts/ingest-sec-companyfacts.js",
  "scripts/refresh-stake-valuations.js"
];

function runScript(script) {
  return new Promise((resolve, reject) => {
    console.log("FINTRAX refresh starting:", script);
    const child = spawn(process.execPath, [script], {
      cwd: process.cwd(),
      env: process.env,
      stdio: "inherit"
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) {
        console.log("FINTRAX refresh completed:", script);
        resolve();
      } else {
        reject(new Error(script + " exited with " + (signal || code)));
      }
    });
  });
}

let client;
let locked = false;
let failures = [];

try {
  client = await pool.connect();
  const result = await client.query(
    "select pg_try_advisory_lock($1::bigint) as locked",
    [lockId]
  );
  locked = result.rows[0]?.locked === true;

  if (!locked) {
    console.log("FINTRAX intelligence refresh skipped: another refresh is already running.");
  } else {
    for (const script of scripts) {
      try {
        await runScript(script);
      } catch (error) {
        failures.push({ script, error: String(error?.message || error) });
        console.error("FINTRAX refresh step failed:", script, error?.message || error);
      }
    }
    if (failures.length) {
      console.error("FINTRAX refresh finished with failures:", JSON.stringify(failures));
      process.exitCode = 1;
    } else {
      console.log("FINTRAX intelligence refresh completed successfully.");
    }
  }
} finally {
  if (client && locked) {
    await client.query("select pg_advisory_unlock($1::bigint)", [lockId]).catch(() => {});
  }
  client?.release();
  await pool.end();
}
