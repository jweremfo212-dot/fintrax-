import pg from "pg";
import { createHash } from "node:crypto";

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

const sourceKey = "sec_edgar_companyfacts";
const batchSize = 100;
const allowedForms = new Set(["10-K", "10-Q", "20-F", "40-F"]);
const specs = [
  { key: "revenue", kind: "duration", tags: ["RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "Revenues", "SalesRevenueNet"] },
  { key: "net_income", kind: "duration", tags: ["NetIncomeLoss", "ProfitLoss"] },
  { key: "operating_income", kind: "duration", tags: ["OperatingIncomeLoss"] },
  { key: "total_assets", kind: "instant", tags: ["Assets"] },
  { key: "total_liabilities", kind: "instant", tags: ["Liabilities"] },
  { key: "stockholders_equity", kind: "instant", tags: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"] },
  { key: "operating_cash_flow", kind: "duration", tags: ["NetCashProvidedByUsedInOperatingActivities"] },
  { key: "cash_and_cash_equivalents", kind: "instant", tags: ["CashAndCashEquivalentsAtCarryingValue"] },
  { key: "shares_outstanding", kind: "instant", unit: "shares", tags: ["EntityCommonStockSharesOutstanding"] }
];
let runId;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = value => createHash("sha256").update(value).digest("hex");

async function fetchFacts(url) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": userAgent, "Accept": "application/json" },
        signal: AbortSignal.timeout(15000)
      });
      if (response.status === 404) return null;
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error("SEC CompanyFacts returned HTTP " + response.status);
        await sleep(1000 * (attempt + 1));
        continue;
      }
      if (!response.ok) throw new Error("SEC CompanyFacts returned HTTP " + response.status);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 2) await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError || new Error("SEC CompanyFacts request failed.");
}

function selectFact(facts, spec) {
  for (const tag of spec.tags) {
    const fact = facts[tag];
    const units = fact?.units?.[spec.unit || "USD"];
    if (Array.isArray(units) && units.length) return { tag, units };
  }
  return null;
}

function validRecord(item, kind) {
  if (!item || !Number.isFinite(Number(item.val)) || !item.end || !allowedForms.has(item.form)) return false;
  if (kind === "instant") return !item.start;
  if (!item.start) return false;
  const days = (Date.parse(item.end) - Date.parse(item.start)) / 86400000;
  return days >= 60 && days <= 400;
}

async function saveCompanyFacts(company, factsData) {
  const saved = await pool.query(
    `insert into private.intelligence_entities
     (entity_type,canonical_name,identifiers,attributes,verification_status)
     values ('company',$1,$2::jsonb,$3::jsonb,'verified')
     on conflict (entity_type, (identifiers->>'cik')) where (identifiers ? 'cik')
     do update set canonical_name=excluded.canonical_name,
       identifiers=private.intelligence_entities.identifiers || excluded.identifiers,
       attributes=private.intelligence_entities.attributes || excluded.attributes,
       verification_status='verified',updated_at=now()
     returning id`,
    [company.name, JSON.stringify({ cik: company.cik }), JSON.stringify({
      registry: "SEC EDGAR",
      ticker: company.ticker || null,
      exchange: company.exchange || null
    })]
  );
  const entityId = saved.rows[0].id;
  const facts = { ...(factsData?.facts?.["us-gaap"] || {}), ...(factsData?.facts?.dei || {}) };
  let inserted = 0;

  for (const spec of specs) {
    const selected = selectFact(facts, spec);
    if (!selected) continue;
    const records = selected.units
      .filter(item => validRecord(item, spec.kind))
      .sort((a, b) => String(a.end).localeCompare(String(b.end)) || String(a.filed).localeCompare(String(b.filed)))
      .slice(-60);

    for (const item of records) {
      const fingerprint = hash([
        company.cik, spec.key, selected.tag, item.form, item.start || "",
        item.end, item.filed || "", item.val, item.fp || ""
      ].join("|"));
      const result = await pool.query(
        `insert into private.intelligence_observations
         (entity_id,metric_key,value_numeric,currency_code,unit,period_start,period_end,as_of,published_at,
          source_key,source_url,evidence_class,confidence,methodology,raw_payload,content_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'primary',1,
          'SEC EDGAR CompanyFacts XBRL value, transcribed without restatement or adjustment. Annual and quarterly filing periods are retained separately.',
          $12::jsonb,$13)
         on conflict (source_key,content_hash) where content_hash is not null do nothing`,
        [
          entityId, "sec_" + spec.key, Number(item.val), spec.unit === "shares" ? null : "USD", spec.unit || "USD", item.start || null, item.end,
          item.end + "T00:00:00Z", item.filed || null, sourceKey,
          "https://data.sec.gov/api/xbrl/companyfacts/CIK" + company.cik + ".json",
          JSON.stringify({
            cik: company.cik, company: company.name, ticker: company.ticker || null,
            tag: selected.tag, form: item.form, fiscalYear: item.fy || null,
            fiscalPeriod: item.fp || null, frame: item.frame || null,
            filed: item.filed || null, start: item.start || null, end: item.end,
            value: item.val, unit: spec.unit || "USD"
          }),
          fingerprint
        ]
      );
      inserted += result.rowCount || 0;
    }
  }
  return inserted;
}

async function main() {
  const started = await pool.query(
    "insert into private.intelligence_runs(job_key,status) values($1,'running') returning id",
    ["sec_companyfacts_incremental"]
  );
  runId = started.rows[0].id;

  const cursorResult = await pool.query(
    "select cursor from private.intelligence_source_cursors where source_key=$1",
    [sourceKey]
  );
  let lastCik = String(cursorResult.rows[0]?.cursor?.lastCik || "");
  let companies = await pool.query(
    `select cik,name,ticker,exchange from private.intelligence_companies
     where ($1='' or cik>$1) order by cik asc limit $2`,
    [lastCik, batchSize]
  );
  let wrapped = false;
  if (!companies.rows.length && lastCik) {
    lastCik = "";
    wrapped = true;
    companies = await pool.query(
      "select cik,name,ticker,exchange from private.intelligence_companies order by cik asc limit $1",
      [batchSize]
    );
  }

  let recordsSeen = 0;
  let observationsInserted = 0;
  let companiesWithoutFacts = 0;
  let lastProcessedCik = lastCik;

  for (const company of companies.rows) {
    const cik = String(company.cik).padStart(10, "0");
    const url = "https://data.sec.gov/api/xbrl/companyfacts/CIK" + cik + ".json";
    const payload = await fetchFacts(url);
    if (payload) {
      observationsInserted += await saveCompanyFacts({ ...company, cik }, payload);
    } else {
      companiesWithoutFacts++;
    }
    recordsSeen++;
    lastProcessedCik = cik;
    if (recordsSeen % 20 === 0) {
      console.log(JSON.stringify({ job: "sec_companyfacts_incremental", progress: recordsSeen, batchSize }));
    }
    await sleep(160);
  }

  const nextCik = companies.rows.length < batchSize ? "" : lastProcessedCik;
  await pool.query(
    `insert into private.intelligence_source_cursors(source_key,cursor,updated_at)
     values ($1,$2::jsonb,now())
     on conflict (source_key) do update set cursor=excluded.cursor,updated_at=now()`,
    [sourceKey, JSON.stringify({
      lastCik: nextCik,
      batchSize,
      lastRunAt: new Date().toISOString(),
      wrapped
    })]
  );

  await pool.query(
    "update private.intelligence_runs set completed_at=now(),status='success',records_seen=$2,records_upserted=$3,metadata=$4::jsonb where id=$1",
    [runId, recordsSeen, observationsInserted, JSON.stringify({
      source: "SEC EDGAR CompanyFacts",
      batchSize,
      companiesWithoutFacts,
      nextCik,
      coverage: "Incremental US SEC registrants with XBRL facts; selected USD US-GAAP metrics only. Not a global company or private-company valuation feed."
    })]
  );
  console.log(JSON.stringify({
    job: "sec_companyfacts_incremental",
    status: "success",
    companiesProcessed: recordsSeen,
    observationsInserted,
    companiesWithoutFacts,
    nextCik
  }));
}

try {
  await main();
} catch (error) {
  const message = String(error?.message || "Unknown SEC CompanyFacts ingestion error").slice(0, 500);
  if (runId) {
    await pool.query(
      "update private.intelligence_runs set completed_at=now(),status='failed',error_summary=$2 where id=$1",
      [runId, message]
    ).catch(() => {});
  }
  console.error("FINTRAX SEC CompanyFacts ingestion failed:", message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
