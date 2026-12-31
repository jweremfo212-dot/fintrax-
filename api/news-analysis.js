function send(res,status,data,headers={}){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff",...headers});res.end(JSON.stringify(data));}
export default async function handler(req,res){
 if(req.method!=="POST"){send(res,405,{error:"Method not allowed"},{Allow:"POST"});return;}
 const key=process.env.GEMINI_API_KEY;if(!key){send(res,503,{error:"AI writing is not configured."});return;}
 const {title,source,excerpt,url}=req.body||{};
 if(typeof title!=="string"||title.length<5||title.length>400||typeof url!=="string"||!/^https?:\/\//i.test(url)){send(res,400,{error:"A valid headline and source URL are required."});return;}
 const safeExcerpt=typeof excerpt==="string"?excerpt.slice(0,2400):"";
 const prompt="You are the FINTRAX News Desk, an independent business, markets, artificial-intelligence and technology newsroom. Write a useful original news article brief based ONLY on the supplied headline and publisher-provided RSS excerpt. This is not a summary of the full linked article because you have not accessed it. Do not invent facts, dates, figures, quotes, company statements, motives or outcomes. Do not use outside knowledge to fill gaps. If the supplied material is too thin, write a shorter brief and clearly state what remains unverified. Use a clear headline, a 250-400 word article when evidence supports it, and sections: The story; Why it matters; What happens next; Source and reporting limits. Keep reported facts separate from your own cautious analysis. No fabricated quotes or unsupported certainty.\n\nPublisher: "+String(source||"Unknown").slice(0,120)+"\nHeadline: "+title+"\nPublisher feed excerpt: "+safeExcerpt+"\nOriginal report: "+url;
 try{
  const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key="+encodeURIComponent(key),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.2,maxOutputTokens:1100}}),signal:AbortSignal.timeout(25000)});
  const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||"AI provider request failed");
  const output=data?.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("\n").trim();if(!output)throw new Error("AI returned no article.");
  send(res,200,{label:"FINTRAX AI News Brief",generatedAt:new Date().toISOString(),analysis:output,source:{name:String(source||"Publisher").slice(0,120),url,title}},{"Cache-Control":"no-store"});
 }catch(e){console.error("FINTRAX AI news writing failed:",e?.message||e);send(res,502,{error:"AI article writing is temporarily unavailable. The original publisher report remains available."});}
}
