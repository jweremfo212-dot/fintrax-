const ALLOWED={all:'(business OR finance OR markets OR acquisition OR merger OR investment)',deals:'(acquisition OR merger OR takeover OR divestiture OR IPO)',companies:'(company OR corporate OR earnings OR CEO OR regulation)',wealth:'(billionaire OR investor OR wealth OR family office OR hedge fund)',technology:'(technology OR artificial intelligence OR semiconductor OR cloud computing)',africa:'(Africa business OR Ghana economy OR African investment OR African companies)'};
const cache=new Map();const inflight=new Map();let queue=Promise.resolve();let lastRequestAt=0;
const CACHE_MS=5*60*1000;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=180, stale-while-revalidate=600":"no-store");res.end(JSON.stringify(body));}
function scheduledFetch(url){
 const task=queue.then(async()=>{
  const wait=Math.max(0,5000-(Date.now()-lastRequestAt));if(wait)await delay(wait);
  lastRequestAt=Date.now();
  const response=await fetch(url,{headers:{"User-Agent":"FINTRAX News Intelligence/1.0","Accept":"application/json"},signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw new Error("GDELT returned HTTP "+response.status);
  const type=String(response.headers.get("content-type")||"");
  if(!type.includes("json"))throw new Error("GDELT returned a non-JSON response.");
  return response.json();
 });
 queue=task.then(()=>undefined,()=>undefined);
 return task;
}
async function loadCategory(category){
 const now=Date.now(),existing=cache.get(category);
 if(existing&&now-existing.savedAt<CACHE_MS)return {...existing.payload,cached:true};
 if(inflight.has(category))return inflight.get(category);
 const task=(async()=>{
  try{
   const endpoint=new URL("https://api.gdeltproject.org/api/v2/doc/doc");
   endpoint.searchParams.set("query",ALLOWED[category]);endpoint.searchParams.set("mode","ArtList");endpoint.searchParams.set("format","json");endpoint.searchParams.set("maxrecords","25");endpoint.searchParams.set("sort","DateDesc");endpoint.searchParams.set("timespan","3d");
   const payload=await scheduledFetch(endpoint);
   const seen=new Set();
   const articles=(Array.isArray(payload.articles)?payload.articles:[]).map(a=>({title:String(a.title||"").trim(),url:String(a.url||""),domain:String(a.domain||""),sourceCountry:String(a.sourcecountry||""),language:String(a.language||""),publishedAt:a.seendate?String(a.seendate):null,image:a.socialimage&&/^https:\/\//i.test(a.socialimage)?String(a.socialimage):null}))
    .filter(a=>a.title&&/^https:\/\//i.test(a.url)&&!seen.has(a.url)&&seen.add(a.url)).slice(0,25);
   const result={category,generatedAt:new Date().toISOString(),window:"Last 3 days",source:"GDELT Project Global Knowledge Graph",articles};
   cache.set(category,{savedAt:Date.now(),payload:result});return result;
  }catch(error){
   console.error("FINTRAX GDELT feed request failed:",error instanceof Error?error.message:"unknown");
   if(existing)return {...existing.payload,cached:true,stale:true};
   throw error;
  }finally{inflight.delete(category);}
 })();
 inflight.set(category,task);return task;
}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const category=String(req.query.category||"all").toLowerCase();
 if(!Object.hasOwn(ALLOWED,category))return send(res,400,{error:"Unknown news category."});
 try{return send(res,200,await loadCategory(category));}
 catch(error){return send(res,503,{error:"The global news feed is temporarily unavailable. Please retry shortly.",category});}
}
