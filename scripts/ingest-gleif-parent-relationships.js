import pg from "pg";
import {createHash} from "node:crypto";
const {Pool}=pg;
if(!process.env.POSTGRES_URL)throw new Error("POSTGRES_URL is required.");
const pool=new Pool({connectionString:process.env.POSTGRES_URL,ssl:process.env.PGSSL==="disable"?false:{rejectUnauthorized:false},max:2,connectionTimeoutMillis:15000,idleTimeoutMillis:5000});
const sourceKey="gleif_level2_parent";
const batchSize=20;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hash=value=>createHash("sha256").update(value).digest("hex");
async function main(){
 const run=(await pool.query("insert into private.intelligence_runs(job_key,status) values($1,'running') returning id",["gleif_level2_parent_relationships"])).rows[0].id;
 try{
  const cur=(await pool.query("select cursor from private.intelligence_source_cursors where source_key=$1",[sourceKey])).rows[0]?.cursor||{};
  let offset=Number(cur.offset||0);if(!Number.isInteger(offset)||offset<0)offset=0;
  const children=(await pool.query(`select id,canonical_name,identifiers->>'lei' as lei from private.intelligence_entities where entity_type='company' and identifiers ? 'lei' order by canonical_name,id offset $1 limit $2`,[offset,batchSize])).rows;
  let checked=0,relationships=0,inserted=0,skipped=0,errors=0;
  for(const child of children){
   checked++;
   try{
    const response=await fetch("https://api.gleif.org/api/v1/lei-records/"+encodeURIComponent(child.lei)+"/direct-parent",{headers:{Accept:"application/vnd.api+json"},signal:AbortSignal.timeout(8000)});
    if(response.status===404){skipped++;continue;}
    if(!response.ok)throw new Error("GLEIF HTTP "+response.status);
    const payload=await response.json();const record=payload.data;const a=record?.attributes||{};const entity=a.entity||{};
    const parentLei=String(a.lei||record?.id||"").trim();const parentName=String(entity.legalName?.name||"").trim();
    if(!parentLei||!parentName){skipped++;continue;}
    const parentSaved=await pool.query(`insert into private.intelligence_entities(entity_type,canonical_name,country_code,identifiers,attributes,verification_status)
      values('company',$1,$2,$3::jsonb,$4::jsonb,'verified')
      on conflict(entity_type,(identifiers->>'lei')) where (identifiers ? 'lei')
      do update set canonical_name=excluded.canonical_name,country_code=coalesce(excluded.country_code,private.intelligence_entities.country_code),attributes=private.intelligence_entities.attributes||excluded.attributes,updated_at=now()
      returning id`,[parentName,entity.legalAddress?.country||null,JSON.stringify({lei:parentLei}),JSON.stringify({registry:"GLEIF",relationshipSource:"GLEIF Level 2",legalForm:entity.legalForm?.id||null})]);
    const parentId=parentSaved.rows[0].id;
    const url="https://api.gleif.org/api/v1/lei-records/"+child.lei+"/direct-parent";
    const fingerprint=hash([child.lei,parentLei,"IS_DIRECTLY_CONSOLIDATED_BY"].join("|"));
    const result=await pool.query(`insert into private.intelligence_ownership(owner_entity_id,subject_entity_id,ownership_type,as_of,source_key,source_url,evidence_class,confidence,methodology,content_hash)
      values($1,$2,'accounting_consolidation_parent',null,$3,$4,'primary',0.9,$5,$6)
      on conflict(subject_entity_id,owner_entity_id,ownership_type,source_key,content_hash) do nothing`,
      [parentId,child.id,sourceKey,url,
       "GLEIF Level 2 direct-parent record. Indicates the legal entity reported as preparing consolidated financial statements for this child under GLEIF's accounting-consolidation definition. It is NOT an equity ownership percentage and does not independently prove beneficial ownership or current control.",fingerprint]);
    relationships++;inserted+=result.rowCount||0;
   }catch(error){errors++;console.error("GLEIF parent lookup failed for",child.lei,String(error?.message||error).slice(0,180));}
   if(checked%5===0)console.log(JSON.stringify({job:"gleif_level2_parent_relationships",progress:checked,batchSize}));
   await pause(1000);
  }
  const nextOffset=children.length<batchSize?0:offset+children.length;
  await pool.query("insert into private.intelligence_source_cursors(source_key,cursor,updated_at) values($1,$2::jsonb,now()) on conflict(source_key) do update set cursor=excluded.cursor,updated_at=now()",[sourceKey,JSON.stringify({offset:nextOffset,batchSize,lastRunAt:new Date().toISOString()})]);
  await pool.query("update private.intelligence_runs set completed_at=now(),status=$2,records_seen=$3,records_upserted=$4,metadata=$5::jsonb where id=$1",[run,errors?"partial":"success",checked,inserted,JSON.stringify({source:"GLEIF Level 2 direct-parent API",relationshipsFound:relationships,skipped,errors,nextOffset,warning:"Accounting consolidation is not the same as share ownership."})]);
  console.log(JSON.stringify({job:"gleif_level2_parent_relationships",status:errors?"partial":"success",checked,relationships,inserted,skipped,errors,nextOffset}));
 }catch(error){await pool.query("update private.intelligence_runs set completed_at=now(),status='failed',error_summary=$2 where id=$1",[run,String(error?.message||error).slice(0,500)]);throw error;}
}
try{await main();}finally{await pool.end();}
