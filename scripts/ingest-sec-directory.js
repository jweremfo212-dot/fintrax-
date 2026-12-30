import pg from "pg";

const { Pool } = pg;
const databaseUrl = process.env.POSTGRES_URL;
const userAgent = process.env.FINTRAX_SEC_USER_AGENT;
if (!databaseUrl) throw new Error("POSTGRES_URL is required.");
if (!userAgent) throw new Error("FINTRAX_SEC_USER_AGENT is required.");

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
  max: 2,
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 5000
});

const sourceUrl = "https://www.sec.gov/files/company_tickers.json";
const startedAt = new Date();
let runId;

async function main() {
  const start = await pool.query(
    "insert into private.intelligence_runs(job_key,status) values($1,'running') returning id",
    ["sec_company_directory"]
  );
  runId = start.rows[0].id;

  const response = await fetch(sourceUrl, {
    headers: { "User-Agent": userAgent, "Accept": "application/json" },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error("SEC directory returned HTTP " + response.status);
  const payload = await response.json();
  const byCik = new Map();
  for (const item of Object.values(payload)) {
    if (!item || !Number.isFinite(Number(item.cik_str)) || typeof item.title !== "string") continue;
    const cik = String(item.cik_str).padStart(10, "0");
    const existing = byCik.get(cik);
    if (!existing) byCik.set(cik, { ...item });
    else if (!existing.ticker && typeof item.ticker === "string") existing.ticker = item.ticker;
  }
  const entries = Array.from(byCik.values());

  let upserted = 0;
  for (let offset = 0; offset < entries.length; offset += 250) {
    const batch = entries.slice(offset, offset + 250);
    const values = [];
    const params = [];
    for (const item of batch) {
      const base = params.length;
      const cik = String(item.cik_str).padStart(10, "0");
      const ticker = typeof item.ticker === "string" ? item.ticker.toUpperCase() : null;
      const exchange = typeof item.exchange === "string" ? item.exchange : null;
      params.push(cik, item.title.trim(), ticker, exchange, sourceUrl, startedAt);
      values.push(`($${base+1},$${base+2},$${base+3},$${base+4},$${base+5},$${base+6})`);
    }
    const result = await pool.query(
      `insert into private.intelligence_companies
       (cik,name,ticker,exchange,source_url,retrieved_at)
       values ${values.join(",")}
       on conflict (cik) do update set
         name=excluded.name,ticker=excluded.ticker,exchange=excluded.exchange,
         source_url=excluded.source_url,retrieved_at=excluded.retrieved_at,
         record_status='verified_directory',updated_at=now()`,
      params
    );
    upserted += result.rowCount || batch.length;
  }

  await pool.query(
    "update private.intelligence_runs set completed_at=now(),status='success',records_seen=$2,records_upserted=$3,metadata=$4::jsonb where id=$1",
    [runId, entries.length, upserted, JSON.stringify({ source: "SEC EDGAR", sourceUrl, startedAt: startedAt.toISOString(), coverage: "US SEC registrant directory; not a complete global company universe" })]
  );
  console.log(JSON.stringify({ job: "sec_company_directory", status: "success", recordsSeen: entries.length, recordsUpserted: upserted }));
}

try {
  await main();
} catch (error) {
  const message = String(error?.message || "Unknown ingestion error").slice(0, 500);
  if (runId) {
    await pool.query(
      "update private.intelligence_runs set completed_at=now(),status='failed',error_summary=$2 where id=$1",
      [runId, message]
    ).catch(() => {});
  }
  console.error("FINTRAX intelligence ingestion failed:", message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
