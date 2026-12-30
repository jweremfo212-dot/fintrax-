import pg from "pg";
const { Pool } = pg;
let pool;
function getPool() {
  if (!process.env.POSTGRES_URL) throw new Error("Database connection is not configured.");
  if (!pool) pool = new Pool({ connectionString:process.env.POSTGRES_URL, ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false}, max:3, connectionTimeoutMillis:8000, idleTimeoutMillis:5000 });
  return pool;
}
function send(res,status,body) {
  res.statusCode=status; res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=600":"no-store");
  res.end(JSON.stringify(body));
}
export default async function handler(req,res) {
  if(req.method!=="GET") { res.setHeader("Allow","GET"); return send(res,405,{error:"Method not allowed."}); }
  try {
    const db=getPool();
    const [peopleResult,stakeResult]=await Promise.all([
      db.query(`select p.id,p.canonical_name,p.slug,p.country_code,p.verification_status,p.attributes,
        n.value_numeric as net_worth,n.currency_code as net_worth_currency,n.as_of as net_worth_as_of,
        n.source_key as net_worth_source,n.source_url as net_worth_source_url,n.evidence_class as net_worth_evidence,
        n.confidence as net_worth_confidence,n.methodology as net_worth_methodology
        from private.intelligence_entities p
        left join lateral (select value_numeric,currency_code,as_of,source_key,source_url,evidence_class,confidence,methodology
          from private.intelligence_observations where entity_id=p.id
          and metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth')
          order by coalesce(as_of,published_at,retrieved_at) desc limit 1) n on true
        where p.entity_type='person' order by p.canonical_name limit 500`),
      db.query(`select distinct on (s.ownership_id) s.ownership_id,s.owner_entity_id,s.subject_entity_id,
        owner.canonical_name as owner_name,subject.canonical_name as company_name,s.value_numeric,s.currency_code,
        s.valuation_method,s.share_price,s.share_price_date,s.company_value,s.company_value_date,
        s.valuation_date,s.as_of,s.source_key,s.source_url,s.confidence,o.stake_percent,o.shares,o.ownership_type
        from private.intelligence_stake_valuations s
        join private.intelligence_entities owner on owner.id=s.owner_entity_id
        join private.intelligence_entities subject on subject.id=s.subject_entity_id
        join private.intelligence_ownership o on o.id=s.ownership_id
        order by s.ownership_id,s.valuation_date desc,s.as_of desc limit 2000`)
    ]);
    const byOwner=new Map();
    for(const s of stakeResult.rows) {
      const x=byOwner.get(s.owner_entity_id)||{count:0,total:0,currency:s.currency_code||"USD"};
      x.count++;
      if(s.value_numeric!=null && x.currency===(s.currency_code||"USD")) x.total+=Number(s.value_numeric);
      byOwner.set(s.owner_entity_id,x);
    }
    const people=peopleResult.rows.map(p=>{
      const x=byOwner.get(p.id)||{count:0,total:0,currency:"USD"};
      return {id:p.id,name:p.canonical_name,slug:p.slug,countryCode:p.country_code,verificationStatus:p.verification_status,
        trackingStatus:p.attributes?.tracking_status||"unclassified",netWorth:p.net_worth==null?null:Number(p.net_worth),
        netWorthCurrency:p.net_worth_currency||null,netWorthAsOf:p.net_worth_as_of||null,netWorthSource:p.net_worth_source||null,
        netWorthSourceUrl:p.net_worth_source_url||null,netWorthEvidence:p.net_worth_evidence||null,
        netWorthConfidence:p.net_worth_confidence==null?null:Number(p.net_worth_confidence),
        netWorthMethodology:p.net_worth_methodology||null,trackedStakeCount:x.count,
        trackedStakeValue:x.count?x.total:null,trackedStakeCurrency:x.currency};
    });
    return send(res,200,{
      generatedAt:new Date().toISOString(),
      coverage:{peopleTracked:people.length,peopleWithSourcedNetWorth:people.filter(p=>p.netWorth!==null).length,
        ownershipRelationshipsValued:stakeResult.rows.length,peopleWithTrackedStakes:people.filter(p=>p.trackedStakeCount>0).length},
      people,
      stakes:stakeResult.rows.map(s=>({ownershipId:s.ownership_id,ownerEntityId:s.owner_entity_id,ownerName:s.owner_name,
        companyName:s.company_name,ownershipType:s.ownership_type,stakePercent:s.stake_percent==null?null:Number(s.stake_percent),
        shares:s.shares==null?null:Number(s.shares),value:s.value_numeric==null?null:Number(s.value_numeric),
        currency:s.currency_code,valuationMethod:s.valuation_method,sharePrice:s.share_price==null?null:Number(s.share_price),
        sharePriceDate:s.share_price_date,companyValue:s.company_value==null?null:Number(s.company_value),
        companyValueDate:s.company_value_date,valuationDate:s.valuation_date,asOf:s.as_of,source:s.source_key,
        sourceUrl:s.source_url,confidence:s.confidence==null?null:Number(s.confidence)})),
      methodology:{
        netWorth:"Person-level net worth is displayed only from a dated, sourced observation. Recorded company stakes are not automatically treated as total personal net worth.",
        publicStake:"Recorded share count multiplied by latest daily closing price, or recorded ownership percentage multiplied by SEC-reported shares outstanding and the latest daily close.",
        privateStake:"Recorded ownership percentage multiplied by the latest sourced company equity or post-money valuation.",
        limitations:"Tracked stake totals can omit debt, taxes, pledges, indirect holdings, dilution, liquidity discounts and unrecorded assets. No value is inferred when required evidence is missing."
      }
    });
  } catch(error) {
    console.error("FINTRAX wealth tracking endpoint failed:",error instanceof Error?error.message:"Unknown error");
    return send(res,503,{error:"Wealth tracking data is temporarily unavailable."});
  }
}
