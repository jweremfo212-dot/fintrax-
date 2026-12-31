import pg from "pg";
const {Pool}=pg;
let pool;
function db(){
 if(!process.env.POSTGRES_URL)throw new Error("Database is not configured.");
 if(!pool)pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:4,connectionTimeoutMillis:7000,idleTimeoutMillis:5000});
 return pool;
}
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=900":"no-store");res.end(JSON.stringify(body));}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const mode=String(req.query.mode||"all");
 if(!["all","ownership","radar","valuation"].includes(mode))return send(res,400,{error:"Unknown intelligence mode."});
 try{
  const database=db();
  const jobs={};
  if(mode==="all"||mode==="ownership")jobs.ownership=database.query(`
   select distinct on(o.owner_entity_id,o.subject_entity_id,o.ownership_type)
    o.owner_entity_id,o.subject_entity_id,owner.canonical_name as owner_name,owner.entity_type as owner_type,
    subject.canonical_name as subject_name,subject.entity_type as subject_type,
    o.ownership_type,o.stake_percent,o.shares,o.as_of,o.source_key,o.source_url,o.evidence_class,o.confidence,o.methodology
   from private.intelligence_ownership o
   join private.intelligence_entities owner on owner.id=o.owner_entity_id
   join private.intelligence_entities subject on subject.id=o.subject_entity_id
   order by o.owner_entity_id,o.subject_entity_id,o.ownership_type,o.as_of desc nulls last,o.created_at desc
   limit 250`);
  if(mode==="all"||mode==="radar")jobs.radar=database.query(`
   select 'observation' as event_type,e.canonical_name,e.entity_type,o.metric_key as event_key,
    coalesce(o.value_text,case when o.value_numeric is not null then o.value_numeric::text end) as event_value,
    o.currency_code,o.as_of,o.published_at,o.source_key,o.source_url,o.evidence_class,o.confidence,o.methodology
   from private.intelligence_observations o
   join private.intelligence_entities e on e.id=o.entity_id
   where e.entity_type='company'\n    and o.metric_key in ('sec_revenue','sec_net_income','sec_operating_income','sec_total_assets','sec_total_liabilities','sec_stockholders_equity','sec_operating_cash_flow','sec_cash_and_cash_equivalents','sec_shares_outstanding')\n    and coalesce(o.as_of,o.published_at,o.retrieved_at)>=now()-interval '120 days'
   union all
   select 'valuation',e.canonical_name,e.entity_type,v.valuation_type,v.value_numeric::text,v.currency_code,
    v.as_of,v.published_at,v.source_key,v.source_url,v.evidence_class,v.confidence,v.methodology
   from private.intelligence_valuations v
   join private.intelligence_entities e on e.id=v.entity_id
   where coalesce(v.as_of,v.published_at)>=now()-interval '120 days'
   order by as_of desc nulls last,published_at desc nulls last
   limit 150`);
  if(mode==="all"||mode==="valuation")jobs.valuation=database.query(`
   select distinct on(e.id,o.metric_key)
    e.id,e.canonical_name,e.country_code,e.identifiers->>'cik' as cik,
    o.metric_key,o.value_numeric,o.currency_code,o.unit,o.period_start,o.period_end,o.as_of,o.published_at,
    o.source_key,o.source_url,o.evidence_class,o.confidence,o.methodology
   from private.intelligence_observations o
   join private.intelligence_entities e on e.id=o.entity_id
   where e.entity_type='company'
    and o.metric_key in ('sec_revenue','sec_net_income','sec_operating_income','sec_total_assets','sec_total_liabilities','sec_stockholders_equity','sec_operating_cash_flow','sec_cash_and_cash_equivalents')
   order by e.id,o.metric_key,o.period_end desc nulls last,o.published_at desc nulls last
   limit 6000
  `);
  const entries=Object.entries(jobs);
  const settled=await Promise.allSettled(entries.map(([,promise])=>promise));
  const data={generatedAt:new Date().toISOString(),coverage:{ownership:"Reported ownership relationships currently stored in FINTRAX; not a complete global ownership register.",radar:"Recent dated observations and valuation records already ingested by FINTRAX; this is not a comprehensive news feed.",valuation:"Company financial observations currently available from ingested sources, including SEC-reported metrics; no unsupported valuation is inferred."}};
  settled.forEach((result,index)=>{const key=entries[index][0];if(result.status==="fulfilled")data[key]=result.value.rows;else{data[key]=[];data.errors??={};data.errors[key]="This data section is temporarily unavailable.";console.error("FINTRAX intelligence section failed:",key,result.reason?.message||"unknown");}});
  return send(res,200,data);
 }catch(error){console.error("FINTRAX intelligence hub failed:",error instanceof Error?error.message:"unknown");return send(res,503,{error:"FINTRAX Intelligence Centre is temporarily unavailable."});}
}
