import pg from "pg";
const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.POSTGRES_URL, ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false }, max: 1 });
const symbols = (process.env.FINTRAX_DAILY_PRICE_SYMBOLS || "AAPL,MSFT,NVDA,AMZN,GOOGL,META,BRK.B,LLY,AVGO,JPM,TSLA,SPCX,WMT,ORCL,V,MA,XOM,COST,JNJ,HD,PG,ABBV,KO,CRM,BAC,AMD,NFLX,ADBE,CVX,PEP,MRK,LIN,CSCO,ACN,MCD,IBM,GE,DIS,QCOM,INTC,AMAT,TXN,UBER,PLTR,SHOP").split(",").map(x=>x.trim().toUpperCase()).filter(Boolean);
const now = new Date();
const date = now.toISOString().slice(0,10);
const weekday = now.getUTCDay();
const utcMinutes = now.getUTCHours()*60 + now.getUTCMinutes();
if (!process.env.POSTGRES_URL) throw new Error("POSTGRES_URL is required.");
if (weekday === 0 || weekday === 6 || utcMinutes < 22*60+15) { console.log("Daily closing-price ingestion waits until after the US market close on a weekday (22:15 UTC or later)."); await pool.end(); process.exit(0); }

function normalizeRows(payload) {
  const root = payload?.data ?? payload?.prices ?? payload?.result ?? payload;
  if (Array.isArray(root)) {
    if (root.length && Array.isArray(root[0])) {
      if (root[0].length >= 6) return root;
      if (root.length >= 6 && root.every(Array.isArray)) {
        const [dates,opens,highs,lows,closes,volumes]=root;
        return dates.map((d,i)=>[d,opens[i],highs[i],lows[i],closes[i],volumes[i]]);
      }
    }
    if (root.length && typeof root[0] === "object") return root.map(x=>[x.date ?? x.timestamp ?? x[0],x.open ?? x[1],x.high ?? x[2],x.low ?? x[3],x.close ?? x[4],x.volume ?? x[5]]);
  }
  if (root && typeof root === "object") {
    const dateCol=root["0"]??root.date??root.dates,openCol=root["1"]??root.open??root.opens;
    const highCol=root["2"]??root.high??root.highs,lowCol=root["3"]??root.low??root.lows;
    const closeCol=root["4"]??root.close??root.closes,volumeCol=root["5"]??root.volume??root.volumes;
    if(Array.isArray(dateCol)&&Array.isArray(openCol)&&Array.isArray(closeCol))return dateCol.map((d,i)=>[d,openCol[i],highCol?.[i],lowCol?.[i],closeCol[i],volumeCol?.[i]]);
    if(Array.isArray(root.rows))return normalizeRows(root.rows);
  }
  throw new Error("Newton Analytics returned an unrecognised daily-price response format.");
}
function asDate(value) {
  if (typeof value === "number" || /^\d{9,13}$/.test(String(value))) {
    const n=Number(value); return new Date(n < 1e12 ? n*1000 : n).toISOString().slice(0,10);
  }
  const d=new Date(value); if(Number.isNaN(d.getTime())) throw new Error("Invalid trading date returned by Newton Analytics."); return d.toISOString().slice(0,10);
}
const client = await pool.connect();
try {
  const prior = await client.query("select count(distinct symbol)::int as symbols_saved from private.market_daily_prices where market='US' and trading_date=$1 and provider='Newton Analytics'", [date]);
  const sufficientlyComplete = Number(prior.rows[0]?.symbols_saved||0) >= Math.ceil(symbols.length*0.8);
  if (sufficientlyComplete) console.log("Newton Analytics daily closing prices already ingested for", date, "with", prior.rows[0].symbols_saved, "symbols.");
  else {
    await client.query("insert into private.market_daily_sync(market,trading_date,status,symbols_requested) values('US',$1,'running',$2) on conflict(market) do update set trading_date=excluded.trading_date,status='running',symbols_requested=excluded.symbols_requested,error=null", [date,symbols.length]);
    let saved=0, failures=[];
    for (const symbol of symbols) {
      try {
        const url=new URL("https://api.newtonanalytics.com/price/");
        url.searchParams.set("ticker",symbol.toLowerCase());
        url.searchParams.set("interval","1d");
        url.searchParams.set("dataType","012345");
        url.searchParams.set("observations","2");
        const response=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});
        if(!response.ok) throw new Error("HTTP "+response.status);
        const payload=await response.json();
        if(payload?.status && Number(payload.status)!==200) throw new Error(payload.statusMessage||payload.message||"Provider returned unsuccessful status.");
        const rows=normalizeRows(payload);
        for(const row of rows.slice(0,2)){
          const tradingDate=asDate(row[0]);
          const open=Number(row[1]),high=Number(row[2]),low=Number(row[3]),close=Number(row[4]),volume=Number(row[5]);
          if(!Number.isFinite(open)||!Number.isFinite(close)) throw new Error("Missing opening or closing price.");
          await client.query(`insert into private.market_daily_prices(symbol,market,trading_date,open,high,low,close,volume,currency,provider,feed,source_url)
            values($1,'US',$2,$3,$4,$5,$6,$7,'USD','Newton Analytics','daily','https://newtonanalytics.com/docs/api/stockprice.php')
            on conflict(symbol,market,trading_date) do update set open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume,retrieved_at=now(),provider=excluded.provider,feed=excluded.feed`,
            [symbol,tradingDate,open,Number.isFinite(high)?high:null,Number.isFinite(low)?low:null,close,Number.isFinite(volume)?volume:null]);
          saved++;
        }
      } catch(error) { failures.push(symbol+": "+String(error?.message||error).slice(0,120)); }
    }
    if(!saved) throw new Error("Newton Analytics returned no usable daily bars. "+failures.slice(0,5).join("; "));
    const completionStatus=saved>=Math.ceil(symbols.length*0.8)?"success":"partial";
    await client.query("update private.market_daily_sync set status=$4,bars_saved=$2,completed_at=now(),error=$3 where market='US' and trading_date=$1",[date,saved,failures.length?failures.slice(0,8).join("; ").slice(0,500):null,completionStatus]);
    console.log("Newton Analytics daily prices saved:",saved,"bars; symbol failures:",failures.length,"sync status:",completionStatus);
  }
} catch(error) {
  await client.query("update private.market_daily_sync set status='failed',error=$2,completed_at=now() where market='US' and trading_date=$1",[date,String(error?.message||error).slice(0,500)]).catch(()=>{});
  throw error;
} finally { client.release(); await pool.end(); }
