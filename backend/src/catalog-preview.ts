// Raw staging index only: never cache user-specific edits or signed image URLs.
let indexCache: {expires:number;value:any[]}|undefined;
let indexPending: Promise<any[]>|undefined;
// Server-only development review. Never import this module in client components.
export async function catalogPreview(origin: string, secret: string, query: string, offset: number, edits:Record<string,import('./catalog-editor.ts').CatalogEdit>={},filters:Record<string,string>={}) {
  if(origin!=='https://development.example.test'||!secret.startsWith('sb_secret_'))throw new Error('Invalid preview configuration');
  async function request(path:string, body?:unknown) {
    const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{apikey:secret,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw new Error('Catalog preview unavailable');
    return r.json();
  }
  if(!indexCache || indexCache.expires<Date.now()){
    indexPending??=Promise.all([
      request('/rest/v1/catalog_import_staging?select=batch_id,source_row,product_data&order=source_row.asc&limit=1000'),
      request('/rest/v1/catalog_image_import_staging?select=source_filename,storage_key,match_status,duplicate_content&limit=1000'),
    ]).then(value=>{indexCache={expires:Date.now()+30000,value};return value;}).finally(()=>{indexPending=undefined;});
    await indexPending;
  }
  const [products,images]=structuredClone(indexCache!.value);
  for(const p of products){const e=edits[`${p.batch_id}:${p.source_row}`];if(e)p.product_data={...p.product_data,Nombre_Comercial:e.name,Categoria:e.category,Material:e.material,Acabado_Color:e.finish,Medidas_cm:e.dimensions};}
  const q=query.toLocaleLowerCase('es');
  const needsReview=(p:any)=>images.some((i:any)=>i.source_filename===p.product_data.Archivo_Foto&&(i.match_status==='ambiguous'||i.duplicate_content));
  const facets=Object.fromEntries([['category','Categoria'],['material','Material'],['finish','Acabado_Color']].map(([key,field])=>[key,[...new Set<string>(products.map((p:any)=>String(p.product_data[field]??'')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'))]));
  const filtered=products.filter((p:any)=>{
    const d=p.product_data;
    return [d.ID_Producto,d.Nombre_Comercial,d.Categoria,d.Material,d.Acabado_Color].join(' ').toLocaleLowerCase('es').includes(q)
      && (!filters.category||d.Categoria===filters.category)&&(!filters.material||d.Material===filters.material)&&(!filters.finish||d.Acabado_Color===filters.finish)
      && (!filters.review||(filters.review==='issues'?needsReview(p):!needsReview(p)));
  });
  if(filters.sort==='name')filtered.sort((a:any,b:any)=>String(a.product_data.Nombre_Comercial).localeCompare(String(b.product_data.Nombre_Comercial),'es'));
  if(filters.sort==='sku')filtered.sort((a:any,b:any)=>String(a.product_data.ID_Producto).localeCompare(String(b.product_data.ID_Producto),'es',{numeric:true}));
  const page=filtered.slice(offset,offset+25);
  const paths=[...new Set<string>(page.flatMap((p:any)=>images.filter((i:any)=>i.source_filename===p.product_data.Archivo_Foto).map((i:any)=>i.storage_key)))];
  const signed=paths.length?await request('/storage/v1/object/sign/catalog-reference-staging',{paths,expiresIn:600}):[];
  const urls=new Map<string,string>(signed.filter((s:any)=>s.signedURL).map((s:any)=>[s.path,`${origin}/storage/v1${s.signedURL}`]));
  return {mode:'staging_review',facets,total:filtered.length,next_offset:offset+page.length<filtered.length?offset+page.length:null,items:page.map((p:any)=>{
    const d=p.product_data;const refs=images.filter((i:any)=>i.source_filename===d.Archivo_Foto);
    const id=`${p.batch_id}:${p.source_row}`;
    return {id,sku:d.ID_Producto,name:d.Nombre_Comercial,category:d.Categoria,material:d.Material??'',finish:d.Acabado_Color??'',dimensions:d.Medidas_cm??'',revision:edits[id]?.revision??0,prices:edits[id]?.prices??[],description:[d.Material,d.Acabado_Color,d.Medidas_cm].filter(Boolean).join(' · '),review_required:refs.some((i:any)=>i.match_status==='ambiguous'||i.duplicate_content),images:refs.map((i:any)=>({url:urls.get(i.storage_key)??null,ambiguous:i.match_status==='ambiguous'}))};
  })};
}
