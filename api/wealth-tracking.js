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
    if (String(req.query?.summary||"")==="people") {
      const result=await db.query(`select p.id,p.canonical_name,p.slug,p.country_code,p.verification_status,p.attributes,
        n.value_numeric as net_worth,n.currency_code as net_worth_currency,n.as_of as net_worth_as_of,
        n.source_key as net_worth_source,n.source_url as net_worth_source_url,
        prior.value_numeric as previous_net_worth,prior.as_of as previous_net_worth_as_of
        from private.intelligence_entities p
        left join lateral (select value_numeric,currency_code,as_of,source_key,source_url
          from private.intelligence_observations where entity_id=p.id
          and metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth')
          order by coalesce(as_of,published_at,retrieved_at) desc,
            case source_key when 'forbes_real_time_billionaires' then 0 when 'komed3_forbes_rtb' then 1 else 2 end
          limit 1) n on true
        left join lateral (select value_numeric,as_of from private.intelligence_observations where entity_id=p.id
          and metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth') and source_key=n.source_key
          and coalesce(as_of,published_at,retrieved_at) < coalesce(n.as_of,'infinity'::timestamptz)
          order by coalesce(as_of,published_at,retrieved_at) desc limit 1) prior on true
        where p.entity_type='person' and coalesce(p.attributes->>'lifecycle_status','living') <> 'deceased'
        order by n.value_numeric desc nulls last,p.canonical_name limit 100`);
      const unique=new Map();
      for(const p of result.rows){
        const key=p.slug||p.id,old=unique.get(key);
        const d=Date.parse(p.net_worth_as_of||0),od=Date.parse(old?.net_worth_as_of||0);
        const pr=p.net_worth_source==="forbes_real_time_billionaires"?2:1,opr=old?.net_worth_source==="forbes_real_time_billionaires"?2:1;
        if(!old||d>od||(d===od&&pr>opr))unique.set(key,p);
      }
      const people=[...unique.values()].map(p=>({id:p.id,name:p.canonical_name,slug:p.slug,countryCode:p.country_code,
        verificationStatus:p.verification_status,netWorth:p.net_worth==null?null:Number(p.net_worth),
        netWorthCurrency:p.net_worth_currency||"USD",netWorthAsOf:p.net_worth_as_of||null,
        netWorthSource:p.net_worth_source==="komed3_forbes_rtb"?"Komed3 Forbes-derived billionaire dataset":
          p.net_worth_source==="forbes_real_time_billionaires"?"Forbes Real-Time Billionaires":p.net_worth_source||null,
        netWorthSourceUrl:p.net_worth_source_url||null,
        previousNetWorth:p.previous_net_worth==null?null:Number(p.previous_net_worth),
        previousNetWorthAsOf:p.previous_net_worth_as_of||null,
        dailyChange:p.net_worth!=null&&p.previous_net_worth!=null?Number(p.net_worth)-Number(p.previous_net_worth):null,
        dailyChangePercent:p.net_worth!=null&&p.previous_net_worth!=null&&Number(p.previous_net_worth)!==0?
          (Number(p.net_worth)-Number(p.previous_net_worth))/Number(p.previous_net_worth)*100:null
      }));
      return send(res,200,{generatedAt:new Date().toISOString(),people});
    }
    const [peopleResult,stakeResult,companyResult]=await Promise.all([
      db.query(`select p.id,p.canonical_name,p.slug,p.country_code,p.verification_status,p.attributes,
        n.value_numeric as net_worth,n.currency_code as net_worth_currency,n.as_of as net_worth_as_of,
        n.source_key as net_worth_source,n.source_url as net_worth_source_url,n.evidence_class as net_worth_evidence,
        n.confidence as net_worth_confidence,n.methodology as net_worth_methodology,
        prior.value_numeric as previous_net_worth,prior.as_of as previous_net_worth_as_of
        from private.intelligence_entities p
        left join lateral (select value_numeric,currency_code,as_of,source_key,source_url,evidence_class,confidence,methodology
          from private.intelligence_observations where entity_id=p.id
          and metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth')
          order by coalesce(as_of,published_at,retrieved_at) desc,
            case source_key when 'forbes_real_time_billionaires' then 0 when 'komed3_forbes_rtb' then 1 else 2 end
          limit 1) n on true
        left join lateral (select value_numeric,as_of from private.intelligence_observations where entity_id=p.id
          and metric_key in ('net_worth_usd','estimated_net_worth_usd','net_worth') and source_key=n.source_key
          and coalesce(as_of,published_at,retrieved_at) < coalesce(n.as_of,'infinity'::timestamptz)
          order by coalesce(as_of,published_at,retrieved_at) desc limit 1) prior on true
        where p.entity_type='person' and coalesce(p.attributes->>'lifecycle_status','living') <> 'deceased' order by n.value_numeric desc nulls last,p.canonical_name limit 5000`),
      db.query(`select o.id as ownership_id,o.owner_entity_id,o.subject_entity_id,
        owner.canonical_name as owner_name,subject.canonical_name as company_name,coalesce(subject.identifiers->>'ticker',subject.attributes->>'ticker') as ticker,
        s.value_numeric,coalesce(s.currency_code,'USD') as currency_code,
        coalesce(s.valuation_method,'Not yet valued: no eligible current company valuation or public daily price input') as valuation_method,
        s.share_price,s.share_price_date,s.company_value,s.company_value_date,
        s.valuation_date,coalesce(s.as_of,o.as_of) as as_of,coalesce(s.source_key,o.source_key) as source_key,
        coalesce(s.source_url,o.source_url) as source_url,coalesce(s.confidence,o.confidence) as confidence,
        o.stake_percent,o.shares,o.ownership_type
        from private.intelligence_ownership o
        join private.intelligence_entities owner on owner.id=o.owner_entity_id
        join private.intelligence_entities subject on subject.id=o.subject_entity_id
        left join lateral(select value_numeric,currency_code,valuation_method,share_price,share_price_date,company_value,company_value_date,valuation_date,as_of,source_key,source_url,confidence
          from private.intelligence_stake_valuations where ownership_id=o.id order by valuation_date desc,as_of desc limit 1)s on true
        where owner.entity_type='person' and subject.entity_type='company'
        order by o.id limit 2000`),
      db.query(`select e.id,e.canonical_name,e.country_code,coalesce(e.identifiers->>'ticker',e.attributes->>'ticker') as ticker,
        v.valuation_type,v.value_numeric as reported_value,v.currency_code,v.as_of as valuation_as_of,
        v.source_key,v.source_url,v.evidence_class,v.confidence,v.methodology,
        p.close as closing_price,p.trading_date as price_date,p.provider,
        so.value_numeric as shares_outstanding,so.as_of as shares_as_of,
        case when p.close is not null and so.value_numeric is not null
          then p.close*so.value_numeric else v.value_numeric end as displayed_value,
        case when p.close is not null and so.value_numeric is not null
          then 'Estimated market capitalisation: SEC shares outstanding × latest daily close'
          else coalesce(v.valuation_type,'Sourced company valuation') end as displayed_method,
        case when p.close is not null and so.value_numeric is not null then p.trading_date else v.as_of::date end as displayed_as_of
        from private.intelligence_entities e
        left join lateral(select valuation_type,value_numeric,currency_code,as_of,source_key,source_url,evidence_class,confidence,methodology
          from private.intelligence_valuations where entity_id=e.id order by as_of desc limit 1)v on true
        left join lateral(select close,trading_date,provider from private.market_daily_prices
          where symbol=upper(coalesce(e.identifiers->>'ticker',e.attributes->>'ticker','')) and market='US' and provider='Newton Analytics'
          order by trading_date desc limit 1)p on true
        left join lateral(select value_numeric,as_of from private.intelligence_observations
          where entity_id=e.id and metric_key='sec_shares_outstanding'
          order by coalesce(as_of,published_at,retrieved_at) desc limit 1)so on true
        where e.entity_type='company'
          and (v.value_numeric is not null or (p.close is not null and so.value_numeric is not null))
        order by displayed_value desc nulls last,e.canonical_name limit 500`)
    ]);
    const byOwner=new Map();
    for(const s of stakeResult.rows) {
      const x=byOwner.get(s.owner_entity_id)||{count:0,valuedCount:0,total:0,currency:s.currency_code||"USD"};
      x.count++;
      if(s.value_numeric!=null && x.currency===(s.currency_code||"USD")) { x.total+=Number(s.value_numeric); x.valuedCount++; }
      byOwner.set(s.owner_entity_id,x);
    }
    const uniquePeopleRows=new Map();
    for(const p of peopleResult.rows){
      const identity=p.slug||p.id,existing=uniquePeopleRows.get(identity);
      const candidateDate=Date.parse(p.net_worth_as_of||0),existingDate=Date.parse(existing?.net_worth_as_of||0);
      const candidatePriority=p.net_worth_source==="forbes_real_time_billionaires"?2:1;
      const existingPriority=existing?.net_worth_source==="forbes_real_time_billionaires"?2:1;
      if(!existing||candidateDate>existingDate||(candidateDate===existingDate&&(candidatePriority>existingPriority||(candidatePriority===existingPriority&&Number(p.net_worth||0)>Number(existing.net_worth||0)))))uniquePeopleRows.set(identity,p);
    }
    const people=[...uniquePeopleRows.values()].map(p=>{
      const x=byOwner.get(p.id)||{count:0,valuedCount:0,total:0,currency:"USD"};
      return {id:p.id,name:p.canonical_name,slug:p.slug,countryCode:p.country_code,verificationStatus:p.verification_status,
        trackingStatus:p.attributes?.tracking_status||"unclassified",wealthSources:Array.isArray(p.attributes?.wealth_sources)?p.attributes.wealth_sources:[],wealthIndustries:Array.isArray(p.attributes?.wealth_industries)?p.attributes.wealth_industries:[],reportedRank:p.attributes?.billionaire_rank??null,netWorth:p.net_worth==null?null:Number(p.net_worth),
        netWorthCurrency:p.net_worth_currency||null,netWorthAsOf:p.net_worth_as_of||null,netWorthSource:p.net_worth_source==="komed3_forbes_rtb"?"Komed3 Forbes-derived billionaire dataset":p.net_worth_source==="forbes_real_time_billionaires"?"Forbes Real-Time Billionaires":p.net_worth_source||null,
        netWorthSourceUrl:p.net_worth_source_url||null,netWorthEvidence:p.net_worth_evidence||null,
        netWorthConfidence:p.net_worth_confidence==null?null:Number(p.net_worth_confidence),
        netWorthMethodology:p.net_worth_methodology||null,previousNetWorth:p.previous_net_worth==null?null:Number(p.previous_net_worth),previousNetWorthAsOf:p.previous_net_worth_as_of||null,dailyChange:p.net_worth!=null&&p.previous_net_worth!=null?Number(p.net_worth)-Number(p.previous_net_worth):null,dailyChangePercent:p.net_worth!=null&&p.previous_net_worth!=null&&Number(p.previous_net_worth)!==0?(Number(p.net_worth)-Number(p.previous_net_worth))/Number(p.previous_net_worth)*100:null,trackedStakeCount:x.count,
        trackedStakeValue:x.valuedCount?x.total:null,trackedStakeCurrency:x.currency};
    });
    return send(res,200,{
      generatedAt:new Date().toISOString(),
      coverage:{peopleTracked:people.length,peopleWithSourcedNetWorth:people.filter(p=>p.netWorth!==null).length,
        ownershipRelationshipsTracked:stakeResult.rows.length,ownershipRelationshipsValued:stakeResult.rows.filter(s=>s.value_numeric!==null).length,peopleWithTrackedStakes:people.filter(p=>p.trackedStakeCount>0).length,companiesWithValuation:companyResult.rows.length},
      people,
      companyValuations:companyResult.rows.map(v=>({companyId:v.id,companyName:v.canonical_name,ticker:v.ticker,countryCode:v.country_code,value:v.displayed_value==null?null:Number(v.displayed_value),currency:v.currency_code||"USD",valuationType:v.displayed_method,asOf:v.displayed_as_of,reportedValuation:v.reported_value==null?null:Number(v.reported_value),source:v.source_key||v.provider||"SEC EDGAR + daily closing prices",sourceUrl:v.source_url||"https://www.sec.gov/edgar",evidenceClass:v.evidence_class||"derived_estimate",confidence:v.confidence==null?null:Number(v.confidence),methodology:v.methodology||v.displayed_method,sharePrice:v.closing_price==null?null:Number(v.closing_price),sharePriceDate:v.price_date,sharesOutstanding:v.shares_outstanding==null?null:Number(v.shares_outstanding)})),
      stakes:stakeResult.rows.map(s=>({ownershipId:s.ownership_id,ownerEntityId:s.owner_entity_id,ownerName:s.owner_name,
        companyName:s.company_name,ticker:s.ticker,ownershipType:s.ownership_type,stakePercent:s.stake_percent==null?null:Number(s.stake_percent),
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
