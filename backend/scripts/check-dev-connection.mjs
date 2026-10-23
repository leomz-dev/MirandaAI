import { readFile } from 'node:fs/promises';
const env = await readFile(new URL('../../frontend/.env.local', import.meta.url), 'utf8');
const values = Object.fromEntries(env.split(/\r?\n/).filter(l=>l.trim()&&!l.trim().startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(),l.slice(i+1).trim().replace(/^['"]|['"]$/g,'')];}));
const url=values.NEXT_PUBLIC_SUPABASE_URL;
const key=values.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if(!url || !url.startsWith('https://') || new URL(url).origin!==(values.NEXT_PUBLIC_MIRANDA_SUPABASE_ORIGIN || url)||!key?.startsWith('sb_publishable_'))throw new Error('Invalid Miranda development configuration');
const checks=[['auth','/auth/v1/settings'],['projects','/rest/v1/projects?select=id,execution_date&limit=0'],['project_visits','/rest/v1/project_visits?select=id,revision&limit=0']];
let blocked=false;
for(const [name,path] of checks){
 try {
  const response=await fetch(url+path,{headers:{apikey:key},signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  const code=response.ok?undefined:data.code;
  console.log(JSON.stringify({check:name,http:response.status,...(code?{code}:{}),interpretation:response.ok?'reachable':code==='PGRST205'?'not_found_in_exposed_schema':code==='42501'?'anonymous_access_denied_schema_requires_authenticated_check':'needs_review'}));
  if(!response.ok)blocked=true;
 }catch{console.log(JSON.stringify({check:name,interpretation:'connection_failed'}));blocked=true;}
}
console.log('Read-only checks only. No login, row data, schema writes, RPC execution or secrets printed.');
process.exitCode=blocked?2:0;
