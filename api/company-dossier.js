import pg from "pg";
const {Pool}=pg;
let pool;
function db(){if(!process.env.POSTGRES_URL)throw new Error("Database is not configured.");if(!pool)pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:3,connectionTimeoutMillis:8000,idleTimeoutMillis:5000});return pool;}
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=900, stale-while-revalidate=1800":"no-store");res.end(JSON.stringify(body));}
async function secJson(url){const ua=process.env.FINTRAX_SEC_USER_AGENT;if(!ua)throw new Error("SEC access is not configured.");const r=await fetch(url,{headers:{"User-Agent":ua,Accept:"application/json"},signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error("SEC returned HTTP "+r.status);return r.json();}
const itemLabels={"1.01":"Entry into a material definitive agreement","1.02":"Termination of a material definitive agreement","2.01":"Completion of an acquisition or disposition of assets","2.02":"Results of operations and financial condition","2.03":"Creation of a direct financial obligation","2.05":"Costs associated with exit or disposal activities","2.06":"Material impairments","5.02":"Changes in directors or executive officers","7.01":"Regulation FD disclosure","8.01":"Other material events","9.01":"Financial statements and exhibits"};
const formLabels={"10-K":"Annual report","10-Q":"Quarterly report","20-F":"Foreign issuer annual report","6-K":"Foreign issuer current report","8-K":"Current report","SC 13D":"Beneficial ownership disclosure","SC 13G":"Beneficial ownership disclosure","13F-HR":"Institutional holdings report","DEF 14A":"Proxy statement"};
function filingUrl(cik,accession,doc){return "https://www.sec.gov/Archives/edgar/data/"+String(cik).replace(/^0+/,"")+"/"+String(accession).replace(/-/g,"")+"/"+encodeURIComponent(doc||"");}

async function filingText(url){
 const ua=process.env.FINTRAX_SEC_USER_AGENT;
 const r=await fetch(url,{headers:{"User-Agent":ua,Accept:"text/html"},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error("SEC filing text unavailable.");
 const html=(await r.text()).slice(0,4000000);
 return html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/\s+/g," ").trim();
}
function extractSection(text,startPattern,endPatterns,maxLength=3200){
 const start=startPattern.exec(text);if(!start)return null;
 const offset=start.index+start[0].length;let end=text.length;
 for(const pattern of endPatterns){const m=pattern.exec(text.slice(offset));if(m&&offset+m.index<end)end=offset+m.index;}
 return text.slice(offset,Math.min(end,offset+maxLength)).trim()||null;
}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const ticker=String(req.query.ticker||"").trim().toUpperCase().replace(/\./g,"-");
 if(!/^[A-Z0-9-]{1,10}$/.test(ticker))return send(res,400,{error:"A valid ticker is required."});
 try{
  const database=db();
  let directory=await database.query("select cik,name,ticker,exchange from private.intelligence_companies where upper(ticker)=$1 limit 1",[ticker.replace(/-/g,".")]);
  let company=directory.rows[0];
  if(!company){
   const listing=await secJson("https://www.sec.gov/files/company_tickers_exchange.json");
   const fields=listing.fields||[],ix={cik:fields.indexOf("cik"),name:fields.indexOf("name"),ticker:fields.indexOf("ticker"),exchange:fields.indexOf("exchange")};
   const row=(listing.data||[]).find(x=>String(x[ix.ticker]||"").toUpperCase()===ticker);
   if(!row)return send(res,404,{error:"This ticker was not found in the SEC company directory."});
   company={cik:row[ix.cik],name:row[ix.name],ticker:row[ix.ticker],exchange:row[ix.exchange]};
  }
  const cik=String(company.cik).padStart(10,"0");
  const submissions=await secJson("https://data.sec.gov/submissions/CIK"+cik+".json");
  const entityResult=await database.query("select id,identifiers,attributes,verification_status from private.intelligence_entities where entity_type='company' and identifiers->>'cik'=$1 limit 1",[cik]);
  const entity=entityResult.rows[0]||null;
  let observations=[],valuations=[],ownership=[],price=null,shares=null;
  if(entity){
   const [obs,val,own,bar,share]=await Promise.all([
    database.query("select distinct on(metric_key,period_end) metric_key,value_numeric,value_text,currency_code,unit,period_start,period_end,as_of,published_at,source_key,source_url,evidence_class,confidence,methodology from private.intelligence_observations where entity_id=$1 and metric_key in ('sec_revenue','sec_net_income','sec_operating_income','sec_total_assets','sec_total_liabilities','sec_stockholders_equity','sec_operating_cash_flow','sec_cash_and_cash_equivalents') order by metric_key,period_end desc,published_at desc nulls last limit 60",[entity.id]),
    database.query("select valuation_type,value_numeric,currency_code,as_of,published_at,source_key,source_url,evidence_class,confidence,methodology,assumptions from private.intelligence_valuations where entity_id=$1 order by as_of desc limit 20",[entity.id]),
    database.query("select o.id,e.canonical_name as owner_name,o.ownership_type,o.stake_percent,o.shares,o.as_of,o.source_key,o.source_url,o.evidence_class,o.confidence,o.methodology from private.intelligence_ownership o left join private.intelligence_entities e on e.id=o.owner_entity_id where o.subject_entity_id=$1 order by o.as_of desc limit 50",[entity.id]),
    database.query("select trading_date,open,high,low,close,volume,currency,provider,source_url from private.market_daily_prices where symbol=$1 and market='US' and provider='Newton Analytics' order by trading_date desc limit 1",[String(company.ticker).toUpperCase()]),
    database.query("select value_numeric,period_end,as_of,published_at from private.intelligence_observations where entity_id=$1 and metric_key='sec_shares_outstanding' order by coalesce(as_of,published_at,retrieved_at) desc limit 1",[entity.id])
   ]);
   observations=obs.rows;valuations=val.rows;ownership=own.rows;price=bar.rows[0]||null;shares=share.rows[0]||null;
  }
  const recent=submissions.filings?.recent||{},filings=[];
  const length=Math.min(80,(recent.form||[]).length);
  for(let i=0;i<length;i++){
   const form=recent.form[i];if(!["8-K","10-K","10-Q","20-F","6-K","SC 13D","SC 13G","13F-HR","DEF 14A"].includes(form))continue;
   const items=String(recent.items?.[i]||"").split(",").map(x=>x.trim()).filter(Boolean);
   const accession=recent.accessionNumber[i],doc=recent.primaryDocument[i],date=recent.filingDate[i];
   filings.push({form,label:formLabels[form]||form,date,reportDate:recent.reportDate?.[i]||null,items:items.map(code=>({code,label:itemLabels[code]||"SEC filing item"})),accession,url:filingUrl(company.cik,accession,doc),document:doc,description:recent.primaryDocDescription?.[i]||""});
  }
  const businessEvents=filings.filter(f=>f.form==="8-K"&&f.items.some(x=>["1.01","1.02","2.01","2.05","2.06","5.02","8.01"].includes(x.code)));
  const detailedEvents=businessEvents.filter(f=>f.items.some(x=>["2.01","1.01","5.02"].includes(x.code))).slice(0,5);
  await Promise.all(detailedEvents.map(async f=>{
   try{
    const ua=process.env.FINTRAX_SEC_USER_AGENT;
    const response=await fetch(f.url,{headers:{"User-Agent":ua,Accept:"text/html"},signal:AbortSignal.timeout(12000)});
    if(!response.ok)return;
    const html=(await response.text()).slice(0,2500000);
    const plain=html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/\s+/g," ");
    const itemCode=f.items.find(x=>["2.01","1.01","5.02"].includes(x.code))?.code;
    const pattern=itemCode==="2.01"?/Item\s+2\.01/i:itemCode==="1.01"?/Item\s+1\.01/i:/Item\s+5\.02/i;
    const match=pattern.exec(plain);
    if(match)f.summary=plain.slice(match.index,match.index+1800).trim();
   }catch(error){console.warn("Could not retrieve filing detail:",f.accession);}
  }));
  const formerNames=(submissions.formerNames||[]).map(x=>({name:x.name,from:x.from,to:x.to})).slice(0,30);
  const acquisitionFilings=filings.filter(f=>f.form==="8-K"&&f.items.some(x=>x.code==="2.01"));
  const annualFiling=filings.find(f=>f.form==="10-K"||f.form==="20-F")||null;
  let businessOverview=null,riskOverview=null,legalProceedings=null;
  if(annualFiling){
   try{
    const annualText=await filingText(annualFiling.url);
    if(annualFiling.form==="10-K"){
     businessOverview=extractSection(annualText,/Item\s+1\.\s*Business/i,[/Item\s+1A\.\s*Risk Factors/i,/Item\s+2\.\s*Properties/i],4200);
     riskOverview=extractSection(annualText,/Item\s+1A\.\s*Risk Factors/i,[/Item\s+1B\./i,/Item\s+2\.\s*Properties/i],2800);
     legalProceedings=extractSection(annualText,/Item\s+3\.\s*Legal Proceedings/i,[/Item\s+4\./i],2200);
    }else{
     businessOverview=extractSection(annualText,/Item\s+4\.\s*Information on the Company/i,[/Item\s+5\./i],4200);
     riskOverview=extractSection(annualText,/Item\s+3\.\s*Key Information/i,[/Item\s+4\./i],2800);
    }
   }catch(error){console.warn("Annual filing section extraction unavailable:",annualFiling.accession);}
  }
  const latestClose=price?.close==null?null:Number(price.close),shareCount=shares?.value_numeric==null?null:Number(shares.value_numeric);
  const marketCap=latestClose!=null&&shareCount!=null?latestClose*shareCount:null;
  return send(res,200,{
   company:{name:submissions.name||company.name,ticker:String(company.ticker).toUpperCase(),cik,exchange:company.exchange||submissions.exchanges?.[0]||null,sic:submissions.sic||null,sector:submissions.sicDescription||null,website:null,verificationStatus:entity?.verification_status||"SEC issuer directory",businessAddress:submissions.addresses?.business||null,mailingAddress:submissions.addresses?.mailing||null,formerNames,firstAvailableFiling:(recent.filingDate||[]).slice(-1)[0]||null,entityId:entity?.id||null},
   market:{price:latestClose,priceDate:price?.trading_date||null,currency:price?.currency||"USD",provider:price?.provider||null,priceSource:price?.source_url||null,sharesOutstanding:shareCount,sharesAsOf:shares?.as_of||shares?.period_end||null,marketCapitalisation:marketCap,marketCapitalisationMethod:marketCap==null?null:"Latest stored daily close × latest SEC-reported shares outstanding"},
   observations,valuations,ownership,filings,businessEvents,acquisitionFilings,
   annualFiling:annualFiling?{date:annualFiling.date,url:annualFiling.url,form:annualFiling.form}:null,
   businessOverview,riskOverview,legalProceedings,
   coverage:{secIssuerRecord:true,financialObservations:observations.length,marketPrice:!!price,sharesOutstanding:!!shares,marketCapitalisation:marketCap!=null,ownershipRelationships:ownership.length,acquisitionRelatedFilings:acquisitionFilings.length},
   methodology:{history:"Former legal names and SEC filing chronology are shown where the issuer's SEC submissions disclose them. The earliest filing shown is the earliest item in the SEC submissions recent-file window, not necessarily the company's founding date.",acquisitions:"An 8-K filing carrying Item 2.01 is flagged as an acquisition/disposition filing. FINTRAX does not infer the acquired target or deal value without reading and verifying the underlying filing.",marketCap:"Estimated market capitalisation is calculated only when a Newton Analytics daily closing price and SEC-reported shares outstanding are both available. It is not enterprise value.",netWorth:"A company valuation or ownership stake is not a person's net worth."},
   retrievedAt:new Date().toISOString()
  });
 }catch(error){console.error("Company dossier failed:",error instanceof Error?error.message:"Unknown error");return send(res,503,{error:"The company dossier is temporarily unavailable."});}
}
