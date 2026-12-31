import pg from "pg";
const {Pool}=pg;
let pool;
function db(){if(!process.env.POSTGRES_URL)throw new Error("Database connection is not configured.");if(!pool)pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:2,connectionTimeoutMillis:7000,idleTimeoutMillis:5000});return pool;}
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=600":"no-store");res.end(JSON.stringify(body));}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const slug=String(req.query.slug||"").trim().toLowerCase();
 if(!/^[a-z0-9-]{2,80}$/.test(slug))return send(res,400,{error:"A valid person slug is required."});
 try{
  const result=await db().query(`select * from (
    select o.value_numeric,o.currency_code,o.as_of,o.source_key,o.source_url,o.evidence_class,o.confidence,o.methodology,
      coalesce(o.as_of,o.published_at,o.retrieved_at) as observed_at
    from private.intelligence_observations o join private.intelligence_entities e on e.id=o.entity_id
    where e.entity_type='person' and e.slug=$1 and o.metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth')
    order by coalesce(o.as_of,o.published_at,o.retrieved_at) desc limit 120
   ) history order by observed_at asc`,[slug]);
  const points=result.rows.map(r=>({value:Number(r.value_numeric),currency:r.currency_code||"USD",asOf:r.as_of,source:r.source_key,sourceUrl:r.source_url,evidenceClass:r.evidence_class,confidence:r.confidence==null?null:Number(r.confidence),methodology:r.methodology}));
  return send(res,200,{slug,points,pointCount:points.length,historyAvailable:points.length>1,generatedAt:new Date().toISOString(),note:points.length>1?"Historical source observations; spacing reflects source publication cadence, not continuous intraday measurement.":"Insufficient historical observations for a meaningful wealth trend. FINTRAX will not fabricate intermediate values."});
 }catch(error){console.error("Person wealth history failed:",error?.message||error);return send(res,503,{error:"Wealth history is temporarily unavailable."});}
}
