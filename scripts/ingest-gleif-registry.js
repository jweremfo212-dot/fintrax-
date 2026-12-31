import pg from "pg";
import { createHash } from "node:crypto";

const { Pool } = pg;
const databaseUrl = process.env.POSTGRES_URL;
if (!databaseUrl) throw new Error("POSTGRES_URL is required.");

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
  max: 2,
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 5000
});

const sourceKey = "gleif_lei";
const pageSize = 100;
const pagesPerRun = 5;
const apiBase = "https://api.gleif.org/api/v1/lei-records";
let runId;

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function main() {
  const started = await pool.query(
    "insert into private.intelligence_runs(job_key,status) values($1,'running') returning id",
    ["gleif_global_lei_registry"]
  );
  runId = started.rows[0].id;

  const cursorResult = await pool.query(
    "select cursor from private.intelligence_source_cursors where source_key=$1",
    [sourceKey]
  );
  let page = Number(cursorResult.rows[0]?.cursor?.nextPage || 1);
  if (!Number.isInteger(page) || page < 1) page = 1;

  let recordsSeen = 0;
  let entitiesUpserted = 0;
  let observationsInserted = 0;
  let totalPages = null;

  for (let i = 0; i < pagesPerRun; i++) {
    const url = new URL(apiBase);
    url.searchParams.set("page[size]", String(pageSize));
    url.searchParams.set("page[number]", String(page));

    const response = await fetch(url, {
      headers: { "Accept": "application/vnd.api+json" },
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) { const detail = (await response.text()).slice(0, 800); throw new Error("GLEIF API returned HTTP " + response.status + ": " + detail); }
    const payload = await response.json();
    const records = Array.isArray(payload.data) ? payload.data : [];
    const reportedLastPage = payload.meta?.pagination?.lastPage ?? payload.meta?.pagination?.last_page;
    if (reportedLastPage != null) totalPages = Number(reportedLastPage);

    if (!records.length) {
      page = 1;
      break;
    }

    for (const record of records) {
      const a = record?.attributes || {};
      const entity = a.entity || {};
      const registration = a.registration || {};
      const lei = String(a.lei || record.id || "").trim();
      const name = String(entity.legalName?.name || "").trim();
      if (!lei || !name) continue;

      const country = entity.legalAddress?.country || null;
      const status = registration.status || entity.status || "UNKNOWN";
      const recordUrl = record.links?.self || url.toString();

      const saved = await pool.query(
        `insert into private.intelligence_entities
         (entity_type,canonical_name,country_code,identifiers,attributes,verification_status)
         values ('company',$1,$2,$3::jsonb,$4::jsonb,'verified')
         on conflict (entity_type, (identifiers->>'lei')) where (identifiers ? 'lei')
         do update set
           canonical_name=excluded.canonical_name,
           country_code=coalesce(excluded.country_code,private.intelligence_entities.country_code),
           identifiers=private.intelligence_entities.identifiers || excluded.identifiers,
           attributes=private.intelligence_entities.attributes || excluded.attributes,
           verification_status='verified',updated_at=now()
         returning id`,
        [name, country, JSON.stringify({ lei }), JSON.stringify({
          registry: "GLEIF",
          lei_registration_status: status,
          legal_form: entity.legalForm?.id || null,
          entity_category: entity.category || null,
          initial_registration_date: registration.initialRegistrationDate || null,
          last_update_date: registration.lastUpdateDate || null
        })]
      );
      const entityId = saved.rows[0].id;

      const fingerprint = hash([lei, status, registration.lastUpdateDate || "", recordUrl].join("|"));
      const observation = await pool.query(
        `insert into private.intelligence_observations
         (entity_id,metric_key,value_text,as_of,source_key,source_url,evidence_class,confidence,methodology,raw_payload,content_hash)
         values ($1,'lei_registration_status',$2,$3,$4,$5,'primary',1,
           'Directly transcribed from the GLEIF LEI record; this verifies registry identity/status, not company financial health.',
           $6::jsonb,$7)
         on conflict (source_key,content_hash) where content_hash is not null do nothing`,
        [entityId, String(status), registration.lastUpdateDate || null, sourceKey, recordUrl, JSON.stringify({
          lei, name, country, status, legalForm: entity.legalForm || null,
          initialRegistrationDate: registration.initialRegistrationDate || null,
          lastUpdateDate: registration.lastUpdateDate || null
        }), fingerprint]
      );
      observationsInserted += observation.rowCount || 0;
      recordsSeen++;
      entitiesUpserted++;
    }

    page++;
    if (records.length < pageSize || (Number.isFinite(totalPages) && page > totalPages)) {
      page = 1;
      break;
    }
  }

  await pool.query(
    `insert into private.intelligence_source_cursors(source_key,cursor,updated_at)
     values ($1,$2::jsonb,now())
     on conflict (source_key) do update set cursor=excluded.cursor,updated_at=now()`,
    [sourceKey, JSON.stringify({ nextPage: page, pageSize, pagesPerRun, lastRunAt: new Date().toISOString() })]
  );

  await pool.query(
    "update private.intelligence_runs set completed_at=now(),status='success',records_seen=$2,records_upserted=$3,metadata=$4::jsonb where id=$1",
    [runId, recordsSeen, entitiesUpserted, JSON.stringify({
      source: "GLEIF",
      sourceUrl: apiBase,
      nextPage: page,
      pageSize,
      pagesPerRun,
      observationsInserted,
      coverage: "Global LEI-registered legal entities only; not a complete company universe and contains no net-worth estimates."
    })]
  );
  console.log(JSON.stringify({
    job: "gleif_global_lei_registry",
    status: "success",
    recordsSeen,
    entitiesUpserted,
    observationsInserted,
    nextPage: page
  }));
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
  console.error("FINTRAX GLEIF ingestion failed:", message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
