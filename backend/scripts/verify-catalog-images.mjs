import { readFile, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createHash } from 'node:crypto';
const env=parseEnv(await readFile(new URL('../.env.local',import.meta.url),'utf8'));
const storageOrigin = env.MIRANDA_SUPABASE_ORIGIN?.trim();
if (!storageOrigin || new URL(storageOrigin).protocol !== 'https:' ||
    new URL(storageOrigin).origin !== storageOrigin || env.MIRANDA_ALLOWED_SUPABASE_ORIGIN?.trim() !== storageOrigin) {
  throw new Error('Set matching HTTPS origins in backend/.env.local');
}
if(!env.SUPABASE_SECRET_KEY?.startsWith('sb_secret_'))throw new Error('Missing backend credential');
const headers={apikey:env.SUPABASE_SECRET_KEY};
const origin=storageOrigin;
const manifest=JSON.parse(await readFile(new URL('../.image-import/manifest.json',import.meta.url),'utf8'));
const bucket=await fetch(`${origin}/storage/v1/bucket/catalog-reference-staging`,{headers,signal:AbortSignal.timeout(15000)});
if(!bucket.ok||(await bucket.json()).public)throw new Error('Private bucket verification failed');
let verified=0;const failed=[];
for(let i=0;i<manifest.files.length;i+=4)await Promise.all(manifest.files.slice(i,i+4).map(async f=>{
 try{
  const r=await fetch(`${origin}/storage/v1/object/authenticated/catalog-reference-staging/drive/${f.drive_id}/${f.sha256}.jpg`,{headers,signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw new Error();
  const bytes=Buffer.from(await r.arrayBuffer());
  if(bytes.length!==f.size||createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw new Error();
  verified++;
 }catch{failed.push(f.drive_id);}
}));
const sample=manifest.files[0];
const publicResponse=await fetch(`${origin}/storage/v1/object/public/catalog-reference-staging/drive/${sample.drive_id}/${sample.sha256}.jpg`,{signal:AbortSignal.timeout(15000)});
const privateAccessVerified=!publicResponse.ok;
const result={verified,failed,privateAccessVerified};
await writeFile(new URL('../.image-import/verification.json',import.meta.url),JSON.stringify(result,null,2));
console.log(JSON.stringify({verified,failed:failed.length,privateAccessVerified}));
if(failed.length||!privateAccessVerified)process.exitCode=1;
