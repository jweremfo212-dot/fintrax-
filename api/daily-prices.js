import pg from "pg";
const {Pool}=pg;
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=3600, stale-while-revalidate=3600":"no-store");res.end(JSON.stringify(body));}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 if(!process.env.POSTGRES_URL)return send(res,503,{error:"Daily price database is not configured."});
 const pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:1});
 try{
  const limit=Math.min(100,Math.max(1,Number(req.query.limit)||50));
  const result=await pool.query(`select p.symbol,p.market,p.trading_date,p.open,p.high,p.low,p.close,p.volume,p.vwap,p.currency,p.provider,p.feed,p.retrieved_at,c.name as company_name
    from (select distinct on(symbol) * from private.market_daily_prices where provider='Newton Analytics' order by symbol,trading_date desc) p
    left join private.intelligence_companies c on upper(c.ticker)=p.symbol
    order by p.symbol limit $1`,[limit]);
  const sync=await pool.query("select market,trading_date,status,symbols_requested,bars_saved,completed_at,error from private.market_daily_sync where market='US'");
  return send(res,200,{prices:result.rows,sync:sync.rows[0]||null,priceBasis:"daily historical opening and closing prices",provider:"Newton Analytics",source:"https://newtonanalytics.com/docs/api/stockprice.php",retrievedAt:new Date().toISOString(),note:"US equities only. Daily historical prices; not intraday or streaming quotes. Rows from other providers are excluded from public display."});
 }catch(error){console.error("Daily prices query failed:",error.message);return send(res,500,{error:"Daily closing prices are temporarily unavailable."});}
 finally{await pool.end();}
}