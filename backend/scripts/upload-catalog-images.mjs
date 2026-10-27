import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseEnv } from 'node:util';
const root=new URL('../.image-import/',import.meta.url);
const env=parseEnv(await readFile(new URL('../.env.local',import.meta.url),'utf8'));
const storageOrigin = env.MIRANDA_SUPABASE_ORIGIN?.trim();
if (!storageOrigin || new URL(storageOrigin).protocol !== 'https:' ||
    new URL(storageOrigin).origin !== storageOrigin || env.MIRANDA_ALLOWED_SUPABASE_ORIGIN?.trim() !== storageOrigin) {
  throw new Error('Set matching HTTPS origins in backend/.env.local');
}
const key=env.SUPABASE_SECRET_KEY;
if(!key?.startsWith('sb_secret_'))throw new Error('Configure SUPABASE_SECRET_KEY in backend/.env.local');
const origin=storageOrigin;
const headers={apikey:key};
async function api(path,options={}) {
  const r=await fetch(origin+path,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw new Error(`Supabase request failed: HTTP ${r.status}`);
  return r;
}
const bucket='catalog-reference-staging';
const existing=await fetch(`${origin}/storage/v1/bucket/${bucket}`,{headers,signal:AbortSignal.timeout(15000)});
const bucketInfo=await existing.json();
if(existing.status===404||(existing.status===400&&String(bucketInfo.statusCode)==='404'))await api('/storage/v1/bucket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:bucket,name:bucket,public:false,file_size_limit:12582912,allowed_mime_types:['image/jpeg']})});
else if(!existing.ok)throw new Error(`Bucket check failed: HTTP ${existing.status}`);
else if(bucketInfo.public)throw new Error('Refusing public staging bucket');
const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
const inventory=JSON.parse(await readFile(new URL('../.image-import/catalog-image-inventory.json',import.meta.url),'utf8'));
const results=[];
for(const f of manifest.files.filter(f=>f.sha256)) {
  try {
    const bytes=await readFile(new URL(f.file,root));
    if(createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw new Error('Hash changed');
    const path=`drive/${f.drive_id}/${f.sha256}.jpg`;
    const check=await fetch(`${origin}/storage/v1/object/authenticated/${bucket}/${path}`,{headers,signal:AbortSignal.timeout(30000)});
    if(check.ok){const remote=Buffer.from(await check.arrayBuffer());if(createHash('sha256').update(remote).digest('hex')!==f.sha256)throw new Error('Remote hash mismatch');}
    else if([400,404].includes(check.status))await api(`/storage/v1/object/${bucket}/${path}`,{method:'POST',headers:{'Content-Type':'image/jpeg','x-upsert':'false'},body:bytes});
    else throw new Error('Object check failed');
    const matches=inventory.rows.filter(r=>r.photo===f.name);
    const ambiguous=matches.some(r=>r.duplicate_sku||r.files.length!==1);
    await api('/rest/v1/catalog_image_import_staging?on_conflict=source_file_id,sha256',{method:'POST',headers:{'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({source_file_id:f.drive_id,source_filename:f.name,sha256:f.sha256,size_bytes:f.size,bucket_id:bucket,storage_key:path,source_rows:matches.map(r=>r.source_row),match_status:ambiguous?'ambiguous':'matched',duplicate_content:manifest.duplicate_content.some(g=>g.some(x=>x.drive_id===f.drive_id))})});
    results.push({id:f.drive_id,status:'uploaded_and_registered'});
  }catch{results.push({id:f.drive_id,status:'failed_retry_safe'});}
  await writeFile(new URL('upload-results.json',root),JSON.stringify(results,null,2));
  if(results.length%20===0)console.log(`Processed ${results.length}/${manifest.files.length}`);
}
console.log(JSON.stringify({completed:results.filter(r=>r.status==='uploaded_and_registered').length,failed:results.filter(r=>r.status!=='uploaded_and_registered').length}));
if(results.some(r=>r.status!=='uploaded_and_registered'))process.exitCode=1;
