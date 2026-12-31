import pg from "pg";
const {Pool}=pg;
const BASE="https://raw.githubusercontent.com/komed3/rtb-api/main/api/profile/";
let pool;
function db(){if(!process.env.POSTGRES_URL)return null;if(!pool)pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:2,connectionTimeoutMillis:7000,idleTimeoutMillis:5000});return pool;}
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=900, stale-while-revalidate=1800":"no-store");res.end(JSON.stringify(body));}
async function source(path,asText=false){const r=await fetch(BASE+path,{headers:{Accept:asText?"text/plain":"application/json"},signal:AbortSignal.timeout(12000)});if(!r.ok)return null;return asText?(await r.text()).trim():r.json();}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const slug=String(req.query.slug||"").trim().toLowerCase();
 if(!/^[a-z0-9-]{2,80}$/.test(slug))return send(res,400,{error:"A valid profile identifier is required."});
 try{
  const [info,bio,rank,updated]=await Promise.all([
   source(slug+"/info"),source(slug+"/bio"),source(slug+"/rank"),source(slug+"/updated",true)
  ]);
  if(!info||!info.name)return send(res,404,{error:"No source profile was found for this person."});
  let wealth=null,entityAttributes={};
  const database=db();
  if(database){
   const entityResult=await database.query("select attributes from private.intelligence_entities where entity_type='person' and slug=$1 order by updated_at desc limit 1",[slug]);
   entityAttributes=entityResult.rows[0]?.attributes||{};
   const result=await database.query(`select value_numeric,currency_code,as_of,source_key,source_url,evidence_class,confidence,methodology
    from private.intelligence_observations o join private.intelligence_entities e on e.id=o.entity_id
    where e.entity_type='person' and e.slug=$1 and o.metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth')
    order by coalesce(o.as_of,o.published_at,o.retrieved_at) desc limit 1`,[slug]);
   wealth=result.rows[0]||null;
  }
  const lifecycleStatus=entityAttributes.lifecycle_status||"living";
  const isDeceased=lifecycleStatus==="deceased"||Boolean(info.deceased);
  const profile={...info,slug,deceased:isDeceased};
  if(slug==="warren-buffett"&&isDeceased)profile.organization={name:"Berkshire Hathaway",title:"Former chairman and CEO"};
  return send(res,200,{profile,lifecycleStatus,dateOfDeath:entityAttributes.date_of_death||null,biography:Array.isArray(bio?.bio)?bio.bio:[],about:Array.isArray(bio?.about)?bio.about:[],
   ranking:rank?.rtb||null,profileUpdatedAt:updated||null,
   netWorth:wealth?{value:Number(wealth.value_numeric),currency:wealth.currency_code||"USD",asOf:wealth.as_of,source:wealth.source_key,sourceUrl:wealth.source_url,evidenceClass:wealth.evidence_class,confidence:wealth.confidence==null?null:Number(wealth.confidence),methodology:wealth.methodology}:null,
   attribution:{name:"Komed3 Real-Time Billionaires API",url:"https://github.com/komed3/rtb-api",license:"MIT",note:"Profile biography and metadata are third-party Forbes-derived material. Profile updates may lag the daily ranking; source dates are shown separately. FINTRAX does not independently verify every biographical statement."}});
 }catch(error){console.error("Billionaire profile retrieval failed:",error?.message||error);return send(res,502,{error:"The external profile source is temporarily unavailable."});}
}
