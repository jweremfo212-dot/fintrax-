import pg from "pg";
const {Pool}=pg;
if(!process.env.POSTGRES_URL) throw new Error("POSTGRES_URL is required.");
const pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:2,connectionTimeoutMillis:12000,idleTimeoutMillis:5000});
async function main(){
 const result=await pool.query(`select o.id as ownership_id,o.owner_entity_id,o.subject_entity_id,o.stake_percent,o.shares,
 owner.canonical_name as owner_name,subject.canonical_name as company_name,
 coalesce(subject.identifiers->>'ticker',subject.attributes->>'ticker') as ticker,
 v.value_numeric as recorded_company_value,v.currency_code as valuation_currency,v.valuation_type,
 v.as_of as valuation_as_of,v.source_key as valuation_source,v.source_url as valuation_source_url,v.confidence as valuation_confidence,
 p.close as closing_price,p.trading_date as price_date,p.provider as price_provider,
 so.value_numeric as shares_outstanding,so.as_of as shares_as_of
 from private.intelligence_ownership o
 join private.intelligence_entities owner on owner.id=o.owner_entity_id
 join private.intelligence_entities subject on subject.id=o.subject_entity_id
 left join lateral(select value_numeric,currency_code,valuation_type,as_of,source_key,source_url,confidence
  from private.intelligence_valuations where entity_id=subject.id
  and (valuation_type ilike '%equity%' or valuation_type ilike '%market_cap%' or valuation_type ilike '%post_money%')
  order by as_of desc limit 1)v on true
 left join lateral(select close,trading_date,provider from private.market_daily_prices
  where symbol=upper(coalesce(subject.identifiers->>'ticker',subject.attributes->>'ticker','')) and market='US' and provider='Newton Analytics'
  order by trading_date desc limit 1)p on true
 left join lateral(select value_numeric,as_of from private.intelligence_observations
  where entity_id=subject.id and metric_key='sec_shares_outstanding'
  order by coalesce(as_of,published_at,retrieved_at) desc limit 1)so on true
 where owner.entity_type='person' and subject.entity_type='company'`);
 let saved=0,skipped=0;
 const valuationDate=new Date().toISOString().slice(0,10);
 for(const r of result.rows){
  let value=null,companyValue=null,method="",currency=r.valuation_currency||"USD";
  let sourceKey=r.valuation_source||"FINTRAX calculated stake value";
  let sourceUrl=r.valuation_source_url||null;
  let confidence=r.valuation_confidence==null?null:Number(r.valuation_confidence);
  const price=r.closing_price==null?null:Number(r.closing_price);
  if(r.shares!=null&&price!=null){
   value=Number(r.shares)*price;method="Recorded share count multiplied by latest stored daily closing price";
   currency="USD";sourceKey=r.price_provider||"daily market closing price";sourceUrl="https://fintrax-zfue.onrender.com/daily-prices.html";
  }else if(r.stake_percent!=null&&r.shares_outstanding!=null&&price!=null){
   companyValue=Number(r.shares_outstanding)*price;value=companyValue*Number(r.stake_percent)/100;
   method="Recorded ownership percentage multiplied by SEC-reported shares outstanding and latest daily closing price";
   currency="USD";sourceKey="SEC EDGAR + daily closing price";sourceUrl="https://www.sec.gov/edgar";
   confidence=confidence==null?0.8:Math.min(confidence,0.95);
  }else if(r.stake_percent!=null&&r.recorded_company_value!=null){
   companyValue=Number(r.recorded_company_value);value=companyValue*Number(r.stake_percent)/100;
   method="Recorded ownership percentage multiplied by latest sourced company equity/post-money valuation";
  }
  if(value==null||!Number.isFinite(value)||value<0){skipped++;continue;}
  const savedRow=await pool.query(`insert into private.intelligence_stake_valuations
   (ownership_id,owner_entity_id,subject_entity_id,valuation_date,value_numeric,currency_code,valuation_method,
    share_price,share_price_date,company_value,company_value_date,source_key,source_url,confidence,as_of)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())
   on conflict(ownership_id,valuation_date) do update set value_numeric=excluded.value_numeric,currency_code=excluded.currency_code,
    valuation_method=excluded.valuation_method,share_price=excluded.share_price,share_price_date=excluded.share_price_date,
    company_value=excluded.company_value,company_value_date=excluded.company_value_date,source_key=excluded.source_key,
    source_url=excluded.source_url,confidence=excluded.confidence,as_of=now() returning id`,
   [r.ownership_id,r.owner_entity_id,r.subject_entity_id,valuationDate,value,currency,method,price,r.price_date,
    companyValue,r.valuation_as_of||r.shares_as_of||null,sourceKey,sourceUrl,confidence]);
  saved+=savedRow.rowCount||0;
 }
 console.log(JSON.stringify({job:"wealth_stake_valuation_refresh",status:"success",ownershipRelationshipsSeen:result.rows.length,
  dailySnapshotsUpserted:saved,relationshipsWithoutEnoughEvidence:skipped,valuationDate}));
}
try{await main();}catch(error){console.error("FINTRAX stake valuation refresh failed:",error instanceof Error?error.message:"Unknown error");process.exitCode=1;}
finally{await pool.end();}
