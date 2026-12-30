import pg from "pg";

const { Pool } = pg;
let pool;
function getPool() {
  if (!process.env.POSTGRES_URL) throw new Error("Database is not configured.");
  if (!pool) pool = new Pool({
    connectionString: process.env.POSTGRES_URL,
    ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
    max: 2,
    connectionTimeoutMillis: 7000,
    idleTimeoutMillis: 5000
  });
  return pool;
}
function send(res,status,body) {
  res.statusCode=status;
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","public, s-maxage=900, stale-while-revalidate=1800");
  res.end(JSON.stringify(body));
}
export default async function handler(req,res) {
  if(req.method!=="GET") { res.setHeader("Allow","GET"); return send(res,405,{error:"Method not allowed."}); }
  const id=String(req.query.id||"");
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return send(res,400,{error:"A valid company entity ID is required."});
  try {
    const db=getPool();
    const entityResult=await db.query(
      `select id,entity_type,canonical_name,slug,country_code,description,identifiers,attributes,verification_status,created_at,updated_at
         from private.intelligence_entities
        where id=$1 and entity_type='company'
        limit 1`,[id]
    );
    if(!entityResult.rows.length) return send(res,404,{error:"This company is not present in the global registry dataset yet."});
    const observations=await db.query(
      `select metric_key,value_numeric,value_text,currency_code,unit,period_start,period_end,as_of,published_at,
              source_key,source_url,evidence_class,confidence,methodology,retrieved_at
         from private.intelligence_observations
        where entity_id=$1
        order by coalesce(as_of,published_at,retrieved_at) desc
        limit 100`,[id]
    );
    const e=entityResult.rows[0];
    const valuationResult=await db.query(
      `select valuation_type,value_numeric,currency_code,as_of,published_at,source_key,source_url,
              evidence_class,confidence,methodology,assumptions
         from private.intelligence_valuations
        where entity_id=$1
        order by as_of desc
        limit 30`,[id]
    );
    const ownershipResult=await db.query(
      `select o.owner_entity_id,e.canonical_name as owner_name,o.ownership_type,o.stake_percent,o.shares,o.as_of,
              o.source_key,o.source_url,o.evidence_class,o.confidence,o.methodology
         from private.intelligence_ownership o
         left join private.intelligence_entities e on e.id=o.owner_entity_id
        where o.subject_entity_id=$1
        order by o.as_of desc
        limit 50`,[id]
    );
    return send(res,200,{
      company:{
        id:e.id,name:e.canonical_name,slug:e.slug,countryCode:e.country_code,
        description:e.description,lei:e.identifiers?.lei||null,
        legalForm:e.attributes?.legal_form||null,
        entityCategory:e.attributes?.entity_category||null,
        registryStatus:e.attributes?.lei_registration_status||"Not supplied",
        initialRegistrationDate:e.attributes?.initial_registration_date||null,
        lastRegistryUpdate:e.attributes?.last_update_date||null,
        verificationStatus:e.verification_status,
        attributes:e.attributes||{}
      },
      evidence:observations.rows,
      valuations:valuationResult.rows,
      ownership:ownershipResult.rows,
      coverage:{
        source:"GLEIF Global Legal Entity Identifier Foundation",
        scope:"This record verifies legal-entity identity and registry status only. It does not establish market value, revenue, ownership, solvency or operating activity.",
        retrievedAt:new Date().toISOString()
      }
    });
  } catch(error) {
    console.error("FINTRAX global company profile failed:",error instanceof Error?error.message:"Unknown error");
    return send(res,503,{error:"The global company profile is temporarily unavailable."});
  }
}
