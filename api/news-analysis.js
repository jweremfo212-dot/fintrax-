function send(res,status,data,headers={}){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","X-Content-Type-Options":"nosniff",...headers});res.end(JSON.stringify(data));}
export default async function handler(req,res){
 if(req.method!=="POST"){send(res,405,{error:"Method not allowed"},{Allow:"POST"});return;}
 const key=process.env.GEMINI_API_KEY;if(!key){send(res,503,{error:"AI analysis is not configured."});return;}
 const {title,source,excerpt,url}=req.body||{};
 if(typeof title!=="string"||title.length<5||title.length>400||typeof url!=="string"||!/^https?:\/\//i.test(url)){send(res,400,{error:"A valid headline and source URL are required."});return;}
 const safeExcerpt=typeof excerpt==="string"?excerpt.slice(0,1800):"";
 const prompt="You are the FINTRAX financial and corporate intelligence editor. Produce a concise, original analysis based only on the supplied headline and short publisher-provided feed excerpt. Do not claim to have read the linked article. Do not invent facts, numbers, quotes, motives, or outcomes. If the feed excerpt is insufficient, explicitly say so and explain what needs verification. Separate reported facts from implications. Return plain text with these headings: What happened; Why it matters; What to watch; Evidence limits. 180-250 words maximum. This is analysis, not a substitute for the publisher's reporting.\n\nPublisher: "+String(source||"Unknown").slice(0,120)+"\nHeadline: "+title+"\nFeed excerpt: "+safeExcerpt+"\nOriginal source URL: "+url;
 try{
  const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+encodeURIComponent(key),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.2,maxOutputTokens:550}}),signal:AbortSignal.timeout(20000)});
  const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||"AI provider request failed");
  const output=data?.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("\n").trim();if(!output)throw new Error("AI returned no analysis.");
  send(res,200,{label:"FINTRAX AI Analysis",generatedAt:new Date().toISOString(),analysis:output,source:{name:String(source||"Publisher").slice(0,120),url,title}},{"Cache-Control":"no-store"});
 }catch(e){console.error("FINTRAX AI news analysis failed:",e?.message||e);send(res,502,{error:"AI analysis is temporarily unavailable. The original report remains available."});}
}
