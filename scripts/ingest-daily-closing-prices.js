import pg from "pg";
const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.POSTGRES_URL, ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false }, max: 1 });
const key = process.env.ALPACA_API_KEY_ID;
const secret = process.env.ALPACA_API_SECRET_KEY;
const symbols = (process.env.FINTRAX_DAILY_PRICE_SYMBOLS || "AAPL,MSFT,NVDA,AMZN,GOOGL,META,BRK.B,LLY,AVGO,JPM,TSLA,WMT,ORCL,V,MA,XOM,COST,JNJ,HD,PG,ABBV,KO,CRM,BAC,AMD,NFLX,ADBE,CVX,PEP,MRK,LIN,CSCO,ACN,MCD,IBM,GE,DIS,QCOM,INTC,AMAT,TXN,UBER,PLTR,SHOP").split(",").map(x=>x.trim().toUpperCase()).filter(Boolean);
const now = new Date();
const date = now.toISOString().slice(0,10);
const weekday = now.getUTCDay();
const utcMinutes = now.getUTCHours()*60 + now.getUTCMinutes();
if (!process.env.POSTGRES_URL) throw new Error("POSTGRES_URL is required.");
if (weekday === 0 || weekday === 6 || utcMinutes < 22*60+15) { console.log("Daily closing-price ingestion waits until after the US market close on a weekday (22:15 UTC or later)."); await pool.end(); process.exit(0); }
if (!key || !secret) { console.log("Daily closing prices skipped: Alpaca credentials are not configured."); await pool.end(); process.exit(0); }
const client = await pool.connect();
try {
  const prior = await client.query("select status from private.market_daily_sync where market='US' and trading_date=$1", [date]);
  if (prior.rows[0]?.status === "success") { console.log("US daily closing prices already ingested for", date); }
  else {
    await client.query("insert into private.market_daily_sync(market,trading_date,status,symbols_requested) values('US',$1,'running',$2) on conflict(market) do update set trading_date=excluded.trading_date,status='running',symbols_requested=excluded.symbols_requested,error=null", [date,symbols.length]);
    const url = new URL("https://data.alpaca.markets/v2/stocks/bars");
    url.searchParams.set("symbols", symbols.join(","));
    url.searchParams.set("timeframe", "1Day");
    url.searchParams.set("limit", "10000");
    url.searchParams.set("adjustment", "all");
    url.searchParams.set("feed", "iex");
    url.searchParams.set("sort", "desc");
    const response = await fetch(url, { headers: { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret, Accept: "application/json" }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error("Alpaca historical bars returned HTTP " + response.status);
    const payload = await response.json();
    const bars = Object.entries(payload.bars || {}).flatMap(([symbol, rows]) => (rows || []).slice(0,2).map(bar=>({symbol,bar})));
    let saved=0;
    for (const {symbol,bar} of bars) {
      const tradingDate = String(bar.t).slice(0,10);
      await client.query(`insert into private.market_daily_prices(symbol,market,trading_date,open,high,low,close,volume,vwap,currency,provider,feed,source_url)
        values($1,'US',$2,$3,$4,$5,$6,$7,$8,'USD','Alpaca','IEX','https://data.alpaca.markets/v2/stocks/bars')
        on conflict(symbol,market,trading_date) do update set open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume,vwap=excluded.vwap,retrieved_at=now(),provider=excluded.provider,feed=excluded.feed`,
        [symbol,tradingDate,bar.o,bar.h,bar.l,bar.c,bar.v,bar.vw ?? null]);
      saved++;
    }
    if (!saved) throw new Error("No daily bars were returned; no empty success was recorded.");
    await client.query("update private.market_daily_sync set status='success',bars_saved=$2,completed_at=now(),error=null where market='US' and trading_date=$1", [date,saved]);
    console.log("Daily closing prices saved:", saved, "bars for", date);
  }
} catch (error) {
  await client.query("update private.market_daily_sync set status='failed',error=$2,completed_at=now() where market='US' and trading_date=$1", [date,String(error?.message||error).slice(0,500)]).catch(()=>{});
  throw error;
} finally { client.release(); await pool.end(); }
