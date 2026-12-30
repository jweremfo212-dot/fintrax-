import { createHmac } from "node:crypto";
import { db, send, currentUser, sameOrigin } from "../lib/auth.js";

function visitorHash(id) {
  return createHmac("sha256", process.env.POSTGRES_URL).update("fintrax-analytics:" + id).digest("hex");
}
async function requireAdmin(req) {
  const user = await currentUser(req);
  if (!user) return { error:"Sign in to your FINTRAX organizational account.", status:401 };
  const result = await db().query("select role from private.users where id=$1 and account_status='active' and email_verified_at is not null",[user.id]);
  if (!result.rowCount || result.rows[0].role !== "org_admin") return { error:"Organization administrator access is required.",status:403 };
  return { user };
}
export default async function handler(req,res) {
  const action=String(req.query?.action||"");
  if(action==="track"){
    if(req.method!=="POST") {res.setHeader("Allow","POST");return send(res,405,{error:"Method not allowed."});}
    if(!sameOrigin(req)) return send(res,403,{error:"Request origin rejected."});
    const visitorId=String(req.body?.visitorId||"");
    const path=String(req.body?.path||"");
    const device=["mobile","tablet","desktop"].includes(req.body?.device)?req.body.device:"unknown";
    if(!/^[0-9a-f-]{36}$/i.test(visitorId)||!/^\/[a-z0-9/_-]{1,120}$/i.test(path)||path.startsWith("/api/")||path==="/organization.html"||path==="/email-centre.html") return send(res,400,{error:"Invalid analytics event."});
    const referrer=typeof req.body?.referrerHost==="string"&&req.body.referrerHost.length<120?req.body.referrerHost.replace(/[^a-z0-9.-]/gi,"").toLowerCase()||null:null;
    try{
      const user=await currentUser(req);
      await db().query("insert into private.site_events(visitor_hash,user_id,event_type,page_path,device_category,referrer_host) values($1,$2,'page_view',$3,$4,$5)",[visitorHash(visitorId),user?.id||null,path,device,referrer]);
      return send(res,202,{ok:true});
    }catch(error){
      console.error("FINTRAX analytics event failed:",error instanceof Error?error.message:"unknown");
      return send(res,503,{error:"Analytics is temporarily unavailable."});
    }
  }
  if(action!=="overview"||req.method!=="GET"){res.setHeader("Allow","GET");return send(res,404,{error:"Analytics route not found."});}
  const auth=await requireAdmin(req);if(auth.error)return send(res,auth.status,{error:auth.error});
  try{
    const [accounts,traffic,series,topPages,devices,referrers]=await Promise.all([
      db().query("select count(*)::int total,count(*) filter(where account_status='active')::int active,count(*) filter(where email_verified_at is not null)::int verified,count(*) filter(where created_at>=now()-interval '7 days')::int new_7d,count(*) filter(where created_at>=now()-interval '30 days')::int new_30d from private.users"),
      db().query("select count(*) filter(where created_at>=now()-interval '7 days')::int views_7d,count(distinct visitor_hash) filter(where created_at>=now()-interval '7 days')::int visitors_7d,count(distinct visitor_hash) filter(where created_at>=now()-interval '7 days' and user_id is null)::int guest_visitors_7d,count(distinct visitor_hash) filter(where created_at>=now()-interval '7 days' and user_id is not null)::int signed_in_visitors_7d,count(*) filter(where created_at>=now()-interval '24 hours')::int views_24h,count(distinct visitor_hash) filter(where created_at>=now()-interval '24 hours')::int visitors_24h,count(distinct visitor_hash) filter(where created_at>=now()-interval '5 minutes')::int online_now,count(distinct visitor_hash) filter(where created_at>=now()-interval '5 minutes' and user_id is null)::int guest_online_now,count(distinct visitor_hash) filter(where created_at>=now()-interval '5 minutes' and user_id is not null)::int signed_in_online_now from private.site_events"),
      db().query("select to_char(day,'Dy') label,to_char(day,'YYYY-MM-DD') date,count(e.id)::int views,count(distinct e.visitor_hash)::int visitors,count(distinct e.visitor_hash) filter(where e.user_id is null)::int guests from generate_series(current_date-6,current_date,interval '1 day') day left join private.site_events e on e.created_at>=day and e.created_at<day+interval '1 day' group by day order by day"),
      db().query("select page_path,count(*)::int views,count(distinct visitor_hash)::int visitors from private.site_events where created_at>=now()-interval '7 days' group by page_path order by views desc limit 8"),
      db().query("select device_category,count(*)::int views from private.site_events where created_at>=now()-interval '7 days' group by device_category order by views desc"),
      db().query("select coalesce(referrer_host,'Direct / unknown') source,count(*)::int visits from private.site_events where created_at>=now()-interval '7 days' group by referrer_host order by visits desc limit 8")
    ]);
    return send(res,200,{ok:true,organization:"FINTRAX",range:"Last 7 days",accounts:accounts.rows[0],traffic:traffic.rows[0],series:series.rows,topPages:topPages.rows,devices:devices.rows,referrers:referrers.rows,generatedAt:new Date().toISOString()});
  }catch(error){
    console.error("FINTRAX organization overview failed:",error instanceof Error?error.message:"unknown");
    return send(res,503,{error:"Organization metrics are temporarily unavailable."});
  }
}
