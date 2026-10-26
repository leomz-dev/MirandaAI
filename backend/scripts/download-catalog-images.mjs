import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../.image-import/', import.meta.url);
await mkdir(root, { recursive: true });
const files = JSON.parse(await readFile(new URL('../.env.image-downloads.json', import.meta.url),'utf8'));
const results = [];
for (let i=0;i<files.length;i+=4) {
  await Promise.all(files.slice(i,i+4).map(async f => {
    try {
      const res=await fetch(f.url,{signal:AbortSignal.timeout(30000)});
      if(!res.ok)throw new Error('download_failed');
      const bytes=Buffer.from(await res.arrayBuffer());
      if(bytes.length!==Number(f.size)||bytes.length>12582912||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw new Error('invalid_jpeg_or_size');
      const sha256=createHash('sha256').update(bytes).digest('hex');
      await writeFile(new URL(`${f.id}.jpg`,root),bytes,{flag:'w'});
      results.push({drive_id:f.id,name:f.name,size:bytes.length,sha256,file:`${f.id}.jpg`});
    }catch{results.push({drive_id:f.id,name:f.name,error:'download_or_validation_failed'});}
  }));
  console.log(`Processed ${Math.min(i+4,files.length)}/${files.length}`);
}
const groups=Object.groupBy(results.filter(r=>r.sha256),r=>r.sha256);
const duplicates=Object.values(groups).filter(g=>g.length>1);
await writeFile(new URL('manifest.json',root),JSON.stringify({files:results,duplicate_content:duplicates},null,2));
console.log(JSON.stringify({downloaded:results.filter(r=>r.sha256).length,failed:results.filter(r=>r.error).length,duplicate_content_groups:duplicates.length}));
if(results.some(r=>r.error))process.exitCode=1;
