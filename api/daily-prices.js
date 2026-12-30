import pg from "pg";
const { Pool } = pg;
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=3600, stale-while-revalidate=3600":"no-store");res.end(JSON.stringify(body));}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 if(process.env.FINTRAX_MARKET_DATA_PUBLIC_DISPLAY!=="true"||process.env.ALPACA_PUBLIC_DISPLAY_LICENSE_CONFIRMED!=="true")return send(res,503,{error:"Daily closing prices are not publicly displayed until the market-data provider confirms redistribution rights for this website.",licenseRequired:true});
 if(!process.env.POSTGRES_URL)return send(res,503,{error:"Daily price database is not configured."});
 const pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:1});
 try{
  const limit=Math.min(100,Math.max(1,Number(req.query.limit)||50));
  const result=await pool.query(`select distinct on(symbol) symbol,market,trading_date,open,high,low,close,volume,vwap,currency,provider,feed,retrieved_at
    from private.market_daily_prices order by symbol,trading_date desc limit $1`,[limit]);
  const sync=await pool.query("select market,trading_date,status,symbols_requested,bars_saved,completed_at,error from private.market_daily_sync where market='US'");
  return send(res,200,{prices:result.rows,sync:sync.rows[0]||null,priceBasis:"daily closing bars",provider:"Alpaca",feed:"IEX",retrievedAt:new Date().toISOString(),note:"US equities only. Daily closing bars; not live quotes."});
 }catch(error){console.error("Daily prices query failed:",error.message);return send(res,500,{error:"Daily closing prices are temporarily unavailable."});}
 finally{await pool.end();}
}
