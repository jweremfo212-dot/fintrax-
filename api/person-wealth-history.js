import pg from "pg";
const {Pool}=pg;
let pool;
const BASE="https://raw.githubusercontent.com/komed3/rtb-api/main/api/profile/";
function db(){if(!process.env.POSTGRES_URL)return null;if(!pool)pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:2,connectionTimeoutMillis:7000,idleTimeoutMillis:5000});return pool;}
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=900, stale-while-revalidate=1800":"no-store");res.end(JSON.stringify(body));}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const slug=String(req.query.slug||"").trim().toLowerCase();
 if(!/^[a-z0-9-]{2,80}$/.test(slug))return send(res,400,{error:"A valid person slug is required."});
 try{
  const response=await fetch(BASE+slug+"/history",{headers:{Accept:"text/plain"},signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error("Daily wealth history source HTTP "+response.status);
  const raw=await response.text();
  const points=raw.trim().split(/\r?\n/).map(line=>{
    const parts=line.trim().split(/\s+/);if(parts.length<3)return null;
    const [date,rank,networth,change,changePct]=parts.map((x,i)=>i===0?x:Number(x));
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(networth))return null;
    return {asOf:date,value:Math.round(networth*1000000),currency:"USD",rank:Number(rank),dailyChange:Math.round(Number(change||0)*1000000),dailyChangePercent:Number(changePct||0),source:"Komed3 Forbes-derived daily wealth history"};
  }).filter(Boolean);
  if(!points.length)throw new Error("No valid daily wealth observations were returned.");
  for(let i=1;i<points.length;i++){
    const previous=points[i-1],current=points[i];
    current.dailyChange=current.value-previous.value;
    current.dailyChangePercent=previous.value?current.dailyChange/previous.value*100:0;
  }
  let intraday=[];
  try{
   const database=db();
   if(database){
    const result=await database.query(`select value_numeric,currency_code,as_of,source_key,source_url
      from private.intelligence_observations o join private.intelligence_entities e on e.id=o.entity_id
      where e.entity_type='person' and e.slug=$1 and o.metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth')
        and o.source_key='forbes_real_time_billionaires'
      order by coalesce(o.as_of,o.published_at,o.retrieved_at) desc limit 12`,[slug]);
    intraday=result.rows.map(r=>({value:Number(r.value_numeric),currency:r.currency_code||"USD",asOf:r.as_of,source:"Forbes Real-Time Billionaires",sourceUrl:r.source_url}));
   }
  }catch(error){console.warn("Intraday wealth observations unavailable:",error?.message||error);}
  return send(res,200,{slug,points,pointCount:points.length,historyCadence:"daily",historyStart:points[0].asOf,historyEnd:points[points.length-1].asOf,intraday,historyAvailable:points.length>1,generatedAt:new Date().toISOString(),note:"Daily estimates are derived from the Forbes-derived Komed3 historical dataset and are not intraday streaming quotes. Separately sourced Forbes Real-Time observations are listed as intraday snapshots when FINTRAX has recorded them."});
 }catch(error){
  console.error("Person wealth history failed:",error?.message||error);
  return send(res,503,{error:"Daily wealth history is temporarily unavailable."});
 }
}
