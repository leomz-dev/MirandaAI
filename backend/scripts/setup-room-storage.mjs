// Run only after authorization for this dev bucket and matching schema migration.
import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
const env=parseEnv(await readFile(new URL('../.env.local',import.meta.url),'utf8'));
const storageOrigin = env.MIRANDA_SUPABASE_ORIGIN?.trim();
if (!storageOrigin || new URL(storageOrigin).protocol !== 'https:' ||
    new URL(storageOrigin).origin !== storageOrigin || env.MIRANDA_ALLOWED_SUPABASE_ORIGIN?.trim() !== storageOrigin) {
  throw new Error('Set matching HTTPS origins in backend/.env.local');
}
if(!env.SUPABASE_SECRET_KEY?.startsWith('sb_secret_'))throw new Error('Missing backend credential');
const origin=storageOrigin+'/storage/v1/bucket';
const headers={apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'};
const bucket='room-draft-photos';
const r=await fetch(`${origin}/${bucket}`,{headers,signal:AbortSignal.timeout(15000)});
const data=await r.json();
if(r.ok){if(data.public)throw new Error('Refusing public photo bucket');console.log('Private room bucket already exists');}
else if(String(data.statusCode)==='404'){
 const created=await fetch(origin,{method:'POST',headers,body:JSON.stringify({id:bucket,name:bucket,public:false,file_size_limit:12582912,allowed_mime_types:['image/jpeg','image/png']}),signal:AbortSignal.timeout(15000)});
 if(!created.ok)throw new Error(`Bucket creation failed: HTTP ${created.status}`);
 console.log('Created private room photo bucket');
}else throw new Error(`Bucket check failed: HTTP ${r.status}`);
