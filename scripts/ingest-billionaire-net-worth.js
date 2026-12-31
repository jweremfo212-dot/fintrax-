import pg from "pg";
const {Pool}=pg;
if(!process.env.POSTGRES_URL) throw new Error("POSTGRES_URL is required.");
const pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:1,connectionTimeoutMillis:15000,idleTimeoutMillis:5000});
const BASE="https://raw.githubusercontent.com/komed3/rtb-api/main/api";
async function getText(path){
 const response=await fetch(BASE+"/"+path,{headers:{Accept:"application/json,text/plain"},signal:AbortSignal.timeout(90000)});
 if(!response.ok) throw new Error("Billionaire source HTTP "+response.status+" for "+path);
 return response.text();
}
async function main(){
 const latestText=(await getText("latest")).trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(latestText)) throw new Error("Unexpected billionaire feed latest-date response: "+latestText.slice(0,80));
 const asOf=latestText;
 const sourceKey="komed3_forbes_rtb";
 const prior=await pool.query("select count(*)::int as records,max(as_of)::date as source_date from private.intelligence_observations where source_key=$1 and metric_key='estimated_net_worth_usd'",[sourceKey]);
 const priorDate=prior.rows[0]?.source_date instanceof Date
  ? prior.rows[0].source_date.toISOString().slice(0,10)
  : String(prior.rows[0]?.source_date||"").slice(0,10);
 if(priorDate===asOf && Number(prior.rows[0]?.records||0)>=1000){
  console.log(JSON.stringify({job:"billionaire_net_worth_ingestion",status:"skipped",sourceDate:asOf,reason:"This exact source snapshot is already ingested.",existingRecords:prior.rows[0].records}));
  return;
 }
 const payload=JSON.parse(await getText("list/rtb/"+asOf));
 if(payload.date!==asOf||!Array.isArray(payload.list)||payload.list.length<1000) throw new Error("Billionaire source list failed date/coverage validation.");
 const records=payload.list.filter(x=>x&&typeof x.name==="string"&&x.name.trim()&&typeof x.networth==="number"&&Number.isFinite(x.networth));
 if(records.length<1000) throw new Error("Billionaire source returned too few usable people.");
 await pool.query(`insert into private.intelligence_sources(source_key,source_name,source_url,source_type,coverage,licensing_note,enabled,updated_at)
 values($1,$2,$3,'third_party_estimate',$4,$5,true,now())
 on conflict(source_key) do update set source_name=excluded.source_name,source_url=excluded.source_url,coverage=excluded.coverage,licensing_note=excluded.licensing_note,enabled=true,updated_at=now()`,
 [sourceKey,"Komed3 Forbes Real-Time Billionaires historical dataset","https://github.com/komed3/rtb-api","Global billionaire list; date-stamped estimates, ranking, citizenship, industry and wealth sources. Historical dataset snapshot date is validated and preserved. Feed reports "+records.length+" records for "+asOf+".","Repository states the dataset is MIT-licensed and may be used without restriction; underlying estimates are Forbes-derived, may be inaccurate/incomplete, and feed refresh frequency is variable. Attribution retained."]);
 const compact=records.map(x=>({name:x.name.trim(),slug:x.uri||null,country:(x.citizenship||"").toUpperCase()||null,rank:x.rank??null,networth_usd:Number((x.networth*1000000).toFixed(0)),industry:x.industry||[],wealth_sources:x.source||[],feed_date:asOf,provider:"Komed3 Forbes Real-Time Billionaires historical dataset"}));
 const result=await pool.query(`
 with src as (
   select distinct on(lower(name)) * from jsonb_to_recordset($1::jsonb)
   as x(name text,slug text,country text,rank integer,networth_usd numeric,industry jsonb,wealth_sources jsonb,feed_date date,provider text)
   order by lower(name),rank nulls last
 ), updated as (
   update private.intelligence_entities e set
     slug=coalesce(e.slug,src.slug),
     country_code=coalesce(e.country_code,src.country),
     attributes=e.attributes||jsonb_build_object('billionaire_rank',src.rank,'wealth_industries',src.industry,'wealth_sources',src.wealth_sources,'wealth_feed','komed3_forbes_rtb','wealth_feed_as_of',src.feed_date),
     updated_at=now()
   from src where e.entity_type='person' and lower(e.canonical_name)=lower(src.name)
   returning e.id,e.canonical_name
 ), inserted as (
   insert into private.intelligence_entities(entity_type,canonical_name,slug,country_code,attributes,verification_status)
   select 'person',src.name,src.slug,src.country,jsonb_build_object('billionaire_rank',src.rank,'wealth_industries',src.industry,'wealth_sources',src.wealth_sources,'wealth_feed','komed3_forbes_rtb','wealth_feed_as_of',src.feed_date),'unverified'
   from src where not exists(select 1 from private.intelligence_entities e where e.entity_type='person' and lower(e.canonical_name)=lower(src.name))
   returning id,canonical_name
 ), matched as (
   select id,canonical_name from updated union all select id,canonical_name from inserted
 ), observations as (
   insert into private.intelligence_observations(entity_id,metric_key,value_numeric,value_text,currency_code,as_of,published_at,source_key,source_url,evidence_class,confidence,methodology,raw_payload,retrieved_at,content_hash)
   select m.id,'estimated_net_worth_usd',src.networth_usd,src.networth_usd::text,'USD',src.feed_date::timestamptz,src.feed_date::timestamptz,'komed3_forbes_rtb','https://github.com/komed3/rtb-api','estimate',0.75,
    'Forbes-derived estimate supplied by the MIT-licensed Komed3 dataset. Source value is expressed in USD millions and converted to USD. Snapshot date is retained; this is not a FINTRAX calculation and must not be represented as current when the source date is old.',
    jsonb_build_object('provider',src.provider,'source_date',src.feed_date,'rank',src.rank,'original_networth_usd_millions',src.networth_usd/1000000,'industry',src.industry,'wealth_sources',src.wealth_sources),
    now(),md5('komed3_forbes_rtb|'||lower(src.name)||'|'||src.feed_date::text)
   from src join matched m on lower(m.canonical_name)=lower(src.name)
   on conflict(source_key,content_hash) where content_hash is not null do update set
    value_numeric=excluded.value_numeric,value_text=excluded.value_text,as_of=excluded.as_of,published_at=excluded.published_at,
    retrieved_at=now(),raw_payload=excluded.raw_payload,methodology=excluded.methodology,confidence=excluded.confidence
   returning id
 )
 select (select count(*) from src) as source_records,(select count(*) from matched) as entities_matched_or_created,(select count(*) from observations) as net_worth_observations;
 `,[JSON.stringify(compact)]);
 console.log(JSON.stringify({job:"billionaire_net_worth_ingestion",status:"success",sourceDate:asOf,...result.rows[0]}));
}
try{await main();}finally{await pool.end();}
