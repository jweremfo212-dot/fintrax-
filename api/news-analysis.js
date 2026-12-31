function send(res,status,data,headers={}){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff",...headers});res.end(JSON.stringify(data));}

export default async function handler(req,res){
 if(req.method!=="POST"){send(res,405,{error:"Method not allowed"},{Allow:"POST"});return;}
 const baseValue=process.env.TITAN_API_URL||"https://titan-3dey.onrender.com";
 const base=baseValue.endsWith("/")?baseValue.slice(0,-1):baseValue;
 const token=process.env.TITAN_SERVICE_TOKEN;
 if(!token){send(res,503,{error:"TITAN service connection is not configured."});return;}
 const {title,source,excerpt,url}=req.body||{};
 let parsedUrl;
 try{parsedUrl=new URL(url);}catch{send(res,400,{error:"A valid headline and source URL are required."});return;}
 if(typeof title!=="string"||title.length<5||title.length>400||!["http:","https:"].includes(parsedUrl.protocol)){send(res,400,{error:"A valid headline and source URL are required."});return;}
 try{
  const response=await fetch(base+"/api/internal/fintrax/news-brief",{method:"POST",headers:{"Content-Type":"application/json","x-titan-service-token":token},body:JSON.stringify({title,source:String(source||"Unknown").slice(0,120),excerpt:typeof excerpt==="string"?excerpt.slice(0,2400):"",url:parsedUrl.toString()}),signal:AbortSignal.timeout(65000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){console.error("TITAN news brief failed:",response.status,String(data?.detail||"").slice(0,240));send(res,response.status===401?502:503,{error:"TITAN could not generate this news brief. Please try again shortly."});return;}
  send(res,200,data,{"Cache-Control":"no-store"});
 }catch(e){console.error("FINTRAX to TITAN news request failed:",e?.message||e);send(res,502,{error:"FINTRAX could not reach TITAN. The original publisher report remains available."});}
}
