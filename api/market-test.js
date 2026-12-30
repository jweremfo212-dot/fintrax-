const SYMBOL_PATTERN = /^[A-Z0-9.-]{1,12}$/;
const PROVIDER_SYMBOLS = {};
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store, max-age=0");res.setHeader("Pragma","no-cache");res.setHeader("Vary","x-fintrax-test-token");res.end(JSON.stringify(body));}
function numeric(value){const n=Number(value);return Number.isFinite(n)?n:null;}
function safeEqual(a,b){if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const expected=process.env.FINTRAX_MARKET_TEST_TOKEN;const supplied=String(req.headers["x-fintrax-test-token"]||"");
 if(!expected||!safeEqual(supplied,expected))return send(res,401,{error:"Private market-testing access is required."});
 const apiKey=process.env.TWELVE_DATA_API_KEY;if(!apiKey)return send(res,503,{error:"Twelve Data API key is not configured."});
 const symbols=[...new Set(String(req.query.symbols||"AAPL,NVDA,MSFT,AMZN").split(",").map(x=>x.trim().toUpperCase()).filter(x=>SYMBOL_PATTERN.test(x)))].slice(0,8);
 if(!symbols.length)return send(res,400,{error:"No supported symbols supplied."});
 try{
  const results=await Promise.all(symbols.map(async symbol=>{
   const url=new URL("https://api.twelvedata.com/quote");url.searchParams.set("symbol",PROVIDER_SYMBOLS[symbol]||symbol);
   const response=await fetch(url,{headers:{Accept:"application/json",Authorization:"apikey "+apiKey},signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw new Error("Twelve Data HTTP "+response.status);
   const data=await response.json();if(data.status==="error"||data.code||data.message&&!data.close)throw new Error(String(data.message||"Provider returned an error").slice(0,180));
   const current=numeric(data.close),previous=numeric(data.previous_close);if(current===null||current<=0||previous===null||previous<=0)return null;
   return {symbol,name:typeof data.name==="string"?data.name:symbol,exchange:typeof data.exchange==="string"?data.exchange:null,current,change:numeric(data.change)??current-previous,percentChange:numeric(data.percent_change)??((current-previous)/previous)*100,high:numeric(data.high),low:numeric(data.low),open:numeric(data.open),previousClose:previous,quoteDateTime:typeof data.datetime==="string"?data.datetime:null,currency:typeof data.currency==="string"?data.currency:"USD"};
  }));
  return send(res,200,{provider:"Twelve Data",quotes:results.filter(Boolean),unavailable:symbols.filter((s,i)=>!results[i]),retrievedAt:new Date().toISOString(),coverage:"User-selected symbols; up to 8 quote requests per refresh.",note:"Private testing view. Quote delay and entitlements depend on the Twelve Data plan."});
 }catch(error){const message=error instanceof Error?error.message:"Unknown provider error";console.error("Private market test failed:",message);return send(res,message.includes("429")?429:502,{error:message.includes("429")?"Twelve Data rate limit reached. Wait before retrying.":"Twelve Data could not return quotes. Check provider entitlements and API limits."});}
}
