const SYMBOL_PATTERN = /^[A-Z0-9.-]{1,16}$/;

function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store, max-age=0");res.setHeader("Pragma","no-cache");res.setHeader("Vary","x-fintrax-test-token");res.end(JSON.stringify(body));}
function numeric(value){const n=Number(value);return Number.isFinite(n)?n:null;}
function safeEqual(a,b){if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function parseSymbols(value){return [...new Set(String(value||"").split(",").map(x=>x.trim().toUpperCase().replace(/^BRK-B$/,"BRK.B")).filter(x=>SYMBOL_PATTERN.test(x)))].slice(0,30);}
function quoteFromAlpaca(symbol,item){
 const trade=item.latestTrade||{},quote=item.latestQuote||{},day=item.dailyBar||{},prev=item.prevDailyBar||{};
 const price=numeric(trade.p)??(numeric(quote.ap)!==null&&numeric(quote.bp)!==null?(numeric(quote.ap)+numeric(quote.bp))/2:numeric(day.c));
 const previous=numeric(prev.c),change=price!==null&&previous!==null?price-previous:null;
 return {symbol,name:symbol,exchange:trade.x||quote.ax||null,current:price,change,percentChange:change!==null&&previous?change/previous*100:null,high:numeric(day.h),low:numeric(day.l),open:numeric(day.o),previousClose:previous,currency:"USD",quoteTimestamp:trade.t||quote.t||null,tradeTimestamp:trade.t||null,quoteType:trade.p!==undefined?"latest_trade":quote.ap!==undefined?"latest_quote_midpoint":"daily_bar_fallback"};
}
async function getAlpaca(symbols){
 const key=process.env.ALPACA_API_KEY_ID||process.env.APCA_API_KEY_ID,secret=process.env.ALPACA_API_SECRET_KEY||process.env.APCA_API_SECRET_KEY;
 if(!key||!secret)throw new Error("Alpaca credentials are not configured.");
 const url=new URL("https://data.alpaca.markets/v2/stocks/snapshots");url.searchParams.set("symbols",symbols.join(","));url.searchParams.set("feed","iex");
 const response=await fetch(url,{headers:{"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
 const responseText=await response.text();
 let data={};
 try{data=responseText?JSON.parse(responseText):{};}catch{data={};}
 if(!response.ok){
  const providerMessage=typeof data.message==="string"?data.message:typeof data.error==="string"?data.error:"No provider error message was returned.";
  const providerCode=typeof data.code==="number"||typeof data.code==="string"?" (code "+String(data.code).slice(0,40)+")":"";
  throw new Error("Alpaca HTTP "+response.status+": "+providerMessage.slice(0,220)+providerCode);
 }
 return symbols.map(symbol=>data[symbol]?quoteFromAlpaca(symbol,data[symbol]):null);
}
async function getTwelveData(symbols){
 const apiKey=process.env.TWELVE_DATA_API_KEY;if(!apiKey)throw new Error("Twelve Data API key is not configured.");
 const results=await Promise.all(symbols.map(async symbol=>{
  const url=new URL("https://api.twelvedata.com/quote");url.searchParams.set("symbol",symbol==="BRK-B"?"BRK.B":symbol);
  const response=await fetch(url,{headers:{Accept:"application/json",Authorization:"apikey "+apiKey},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error("Twelve Data HTTP "+response.status);
  const data=await response.json();if(data.status==="error"||data.code||data.message&&!data.close)throw new Error(String(data.message||"Twelve Data provider error").slice(0,180));
  const current=numeric(data.close),previous=numeric(data.previous_close);if(current===null||current<=0||previous===null||previous<=0)return null;
  return {symbol,name:typeof data.name==="string"?data.name:symbol,exchange:typeof data.exchange==="string"?data.exchange:null,current,change:numeric(data.change)??current-previous,percentChange:numeric(data.percent_change)??((current-previous)/previous)*100,high:numeric(data.high),low:numeric(data.low),open:numeric(data.open),previousClose:previous,currency:typeof data.currency==="string"?data.currency:"USD",quoteTimestamp:typeof data.timestamp==="number"?new Date(data.timestamp*1000).toISOString():typeof data.datetime==="string"?data.datetime:null,quoteType:"provider_quote"};
 }));
 return results;
}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const expected=process.env.FINTRAX_MARKET_TEST_TOKEN,supplied=String(req.headers["x-fintrax-test-token"]||"");
 if(!expected||!safeEqual(supplied,expected))return send(res,401,{error:"Private market-testing access is required."});
 const symbols=parseSymbols(req.query.symbols||"AAPL,NVDA,MSFT,AMZN");
 if(!symbols.length)return send(res,400,{error:"No valid symbols supplied."});
 const requested=String(req.query.provider||process.env.FINTRAX_MARKET_PROVIDER||"auto").toLowerCase();
 const hasAlpaca=!!(process.env.ALPACA_API_KEY_ID||process.env.APCA_API_KEY_ID)&&!!(process.env.ALPACA_API_SECRET_KEY||process.env.APCA_API_SECRET_KEY);
 const hasTwelve=!!process.env.TWELVE_DATA_API_KEY;
 const provider=requested==="auto"?(hasAlpaca?"alpaca":"twelvedata"):requested;
 if(provider==="alpaca"&&!hasAlpaca)return send(res,503,{error:"Alpaca is selected but ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY are not configured.",setupRequired:true});
 if(provider==="twelvedata"&&!hasTwelve)return send(res,503,{error:"Twelve Data is selected but TWELVE_DATA_API_KEY is not configured.",setupRequired:true});
 if(!["alpaca","twelvedata"].includes(provider))return send(res,400,{error:"Provider must be alpaca, twelvedata or auto."});
 try{
  const results=provider==="alpaca"?await getAlpaca(symbols):await getTwelveData(symbols);
  const quotes=results.filter(Boolean),unavailable=symbols.filter((s,i)=>!results[i]);
  return send(res,200,{provider:provider==="alpaca"?"Alpaca IEX":"Twelve Data",feed:provider==="alpaca"?"IEX (single-exchange real-time feed)":"Provider-selected US equity feed",coverage:"User-selected symbols, up to 30 per request; this is not an all-market streaming subscription.",quotes,unavailable,retrievedAt:new Date().toISOString(),timestampPolicy:"Each quote includes the provider event timestamp when supplied. retrievedAt is FINTRAX server retrieval time, not the market event time.",publicDisplayEnabled:false,disclaimer:"Private testing only. Real-time feed coverage and rights depend on provider entitlements. Public redistribution remains disabled."});
 }catch(error){const message=error instanceof Error?error.message:"Unknown provider error";console.error("Private market test failed:",message);const limited=message.includes("429");return send(res,limited?429:502,{error:limited?"Provider rate limit reached. Wait before retrying.":"Market provider request failed: "+message.slice(0,180),provider});}
}
