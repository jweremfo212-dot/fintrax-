const ALLOWED={all:'(business OR finance OR company OR markets OR economy OR acquisition OR merger OR billionaire OR investment)',deals:'(acquisition OR merger OR takeover OR divestiture OR IPO OR investment)',companies:'(company OR corporate OR earnings OR CEO OR regulation OR bankruptcy)',wealth:'(billionaire OR investor OR wealth OR family office OR hedge fund)',technology:'(technology OR artificial intelligence OR semiconductor OR cloud computing OR data center)',africa:'(Africa business OR Ghana economy OR African investment OR African companies OR African banking)'};
function send(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=900":"no-store");res.end(JSON.stringify(body));}
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
 const category=String(req.query.category||"all").toLowerCase();
 if(!Object.hasOwn(ALLOWED,category))return send(res,400,{error:"Unknown news category."});
 try{
  const endpoint=new URL("https://api.gdeltproject.org/api/v2/doc/doc");
  endpoint.searchParams.set("query",ALLOWED[category]);
  endpoint.searchParams.set("mode","ArtList");
  endpoint.searchParams.set("format","json");
  endpoint.searchParams.set("maxrecords","50");
  endpoint.searchParams.set("sort","DateDesc");
  endpoint.searchParams.set("timespan","7d");
  const response=await fetch(endpoint,{headers:{"User-Agent":"FINTRAX News Intelligence/1.0","Accept":"application/json"},signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("News source returned HTTP "+response.status);
  const payload=await response.json();
  const seen=new Set();
  const articles=(Array.isArray(payload.articles)?payload.articles:[]).map(a=>({
   title:String(a.title||"").trim(),
   url:String(a.url||""),
   domain:String(a.domain||""),
   sourceCountry:String(a.sourcecountry||""),
   language:String(a.language||""),
   publishedAt:a.seendate?String(a.seendate):null,
   image:a.socialimage&&/^https:\/\//i.test(a.socialimage)?String(a.socialimage):null
  })).filter(a=>a.title&&/^https:\/\//i.test(a.url)&&!seen.has(a.url)&&seen.add(a.url)).slice(0,50);
  return send(res,200,{category,generatedAt:new Date().toISOString(),window:"Last 7 days",source:"GDELT Project Global Knowledge Graph",articles});
 }catch(error){console.error("FINTRAX news feed unavailable:",error instanceof Error?error.message:"unknown");return send(res,503,{error:"The global news feed is temporarily unavailable.",category});}
}
