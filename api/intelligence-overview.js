import pg from "pg";

const { Pool } = pg;
let pool;
function getPool() {
  if (!process.env.POSTGRES_URL) throw new Error("Database connection is not configured.");
  if (!pool) pool = new Pool({
    connectionString: process.env.POSTGRES_URL,
    ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
    max: 3,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 5000
  });
  return pool;
}
function send(res,status,body) {
  res.statusCode=status;
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=600":"no-store");
  res.end(JSON.stringify(body));
}
export default async function handler(req,res) {
  if(req.method!=="GET") { res.setHeader("Allow","GET"); return send(res,405,{error:"Method not allowed."}); }
  try {
    const db=getPool();
    const [entities,observations,runs,sources,metrics]=await Promise.all([
      db.query("select entity_type,count(*)::int as count from private.intelligence_entities group by entity_type"),
      db.query("select count(*)::int as total, count(*) filter(where evidence_class='primary')::int as primary_count, count(*) filter(where evidence_class='estimate')::int as estimate_count, max(retrieved_at) as latest_retrieval from private.intelligence_observations"),
      db.query("select job_key,status,started_at,completed_at,records_seen,records_upserted,error_summary from private.intelligence_runs order by started_at desc limit 8"),
      db.query("select source_key,source_name,source_type,coverage,enabled,updated_at from private.intelligence_sources order by source_name"),
      db.query("select metric_key,count(*)::int as observations from private.intelligence_observations group by metric_key order by observations desc limit 12")
    ]);
    const counts=Object.fromEntries(entities.rows.map(row=>[row.entity_type,Number(row.count)]));
    return send(res,200,{
      generatedAt:new Date().toISOString(),
      coverage:{people:counts.person||0,companies:counts.company||0,organizations:counts.organization||0,funds:counts.fund||0,assets:counts.asset||0},
      evidence:{total:observations.rows[0].total,primary:observations.rows[0].primary_count,estimates:observations.rows[0].estimate_count,lastRetrievedAt:observations.rows[0].latest_retrieval},
      recentRuns:runs.rows.map(row=>({job:row.job_key,status:row.status,startedAt:row.started_at,completedAt:row.completed_at,recordsSeen:row.records_seen,recordsUpserted:row.records_upserted,error:row.error_summary})),
      sources:sources.rows,
      leadingMetrics:metrics.rows,
      note:"Counts describe records currently stored in FINTRAX. Registry records do not imply verified wealth, ownership or company financial completeness."
    });
  } catch(error) {
    console.error("FINTRAX intelligence overview failed:",error instanceof Error?error.message:"Unknown error");
    return send(res,503,{error:"Intelligence database is temporarily unavailable."});
  }
}
