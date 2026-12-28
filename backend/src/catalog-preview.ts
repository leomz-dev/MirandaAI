import { categoryOptions, categorySources, roomSources } from "./catalog-taxonomy.ts";
import { isAllowedSupabaseOrigin } from './config.ts';

// Raw staging index only: never cache user-specific edits or signed image URLs.
let indexCache: {expires:number;value:[any[],any[],any[]]}|undefined;
let indexPending: Promise<[any[],any[],any[]]>|undefined;
/** Tras cambiar un precio, la siguiente consulta lo lee de la base. */
export const refreshCatalogIndex=()=>{indexCache=undefined;indexPending=undefined;};
/** El Excel indica un ambiente; las creadas en la aplicación pueden llevar varios. */
const spacesOf=(d:any):string[]=>d.Espacios??[d.Espacio_Principal];
// Server-only staging review. Never import this module in client components.
export async function catalogPreview(origin: string, secret: string, query: string, offset: number, edits:Record<string,import('./catalog-editor.ts').CatalogEdit>={},filters:Record<string,string>={}, allowedOrigin?: string) {
  if(!isAllowedSupabaseOrigin(origin, allowedOrigin)||!secret.startsWith('sb_secret_'))throw new Error('Invalid preview configuration');
  async function request(path:string, body?:unknown) {
    const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{apikey:secret,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw new Error('Catalog preview unavailable');
    return r.json();
  }
  // PostgREST caps a single response; page until exhausted so the staging index is
  // never silently truncated. A hard ceiling keeps a runaway query bounded.
  async function fetchAll(path:string) {
    const rows:any[]=[];
    for(let from=0;from<200000;from+=1000){
      const page:any[]=await request(`${path}&limit=1000&offset=${from}`);
      rows.push(...page);
      if(page.length<1000)return rows;
    }
    throw new Error('Catalog preview index too large');
  }
  if(filters.fresh)refreshCatalogIndex();
  let index=indexCache&&indexCache.expires>=Date.now()?indexCache.value:undefined;
  if(!index){
    // Una lectura empezada antes de cambiar un precio no se guarda: traería el anterior.
    const load:Promise<[any[],any[],any[]]>=indexPending??=Promise.all([
      fetchAll('/rest/v1/catalog_import_staging?select=batch_id,source_row,product_data,request_id,archived_at&order=source_row.asc,batch_id.asc'),
      fetchAll('/rest/v1/catalog_image_import_staging?select=source_filename,storage_key,match_status,duplicate_content&order=source_filename.asc'),
      // Sin precios el catálogo se sigue pudiendo consultar.
      fetchAll('/rest/v1/catalog_reference_prices?status=eq.published&select=batch_id,source_row,city,unit,amount_minor,valid_from,valid_until,is_test&order=batch_id.asc,source_row.asc,city.asc,valid_from.asc').catch(():any[]=>[]),
    ]).then(value=>{if(indexPending===load)indexCache={expires:Date.now()+30000,value};return value;}).finally(()=>{if(indexPending===load)indexPending=undefined;});
    index=await load;
  }
  const [stored,images,references]=structuredClone(index);
  // Una eliminada solo la ven quien la recupera y los ambientes que ya la tienen elegida.
  const products=stored.filter((p:any)=>filters.archived==='include'||!!p.archived_at===(filters.archived==='only'));
  // La ficha de una referencia creada en la aplicación es de todo el equipo: no admite borradores privados.
  for(const p of products){const e=edits[`${p.batch_id}:${p.source_row}`];if(e&&!p.request_id)p.product_data={...p.product_data,Nombre_Comercial:e.name,Categoria:e.category,Material:e.material,Acabado_Color:e.finish,Medidas_cm:e.dimensions};}
  const q=query.toLocaleLowerCase('es');
  const needsReview=(p:any)=>images.some((i:any)=>i.source_filename===p.product_data.Archivo_Foto&&(i.match_status==='ambiguous'||i.duplicate_content));
  const facets=Object.fromEntries([['category','Categoria'],['material','Material'],['finish','Acabado_Color']].map(([key,field])=>[key,[...new Set<string>(products.map((p:any)=>String(p.product_data[field]??'')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'))]));
  facets.category = categoryOptions(facets.category);
  const categories = categorySources(filters.category ?? "");
  const rooms = roomSources(filters.space ?? "");
  const filtered=products.filter((p:any)=>{
    const d=p.product_data;
    return [d.ID_Producto,d.Nombre_Comercial,d.Categoria,d.Material,d.Acabado_Color].join(' ').toLocaleLowerCase('es').includes(q)
      && (!categories.length || categories.includes(d.Categoria)) && (!rooms.length || spacesOf(d).some(space=>rooms.includes(space)))&&(!filters.material||d.Material===filters.material)&&(!filters.finish||d.Acabado_Color===filters.finish)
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
    const rates=references.filter((r:any)=>r.batch_id===p.batch_id && r.source_row===p.source_row);
    // `prices` es solo el borrador privado del editor. `rates` son las tarifas que usa la cotización,
    // con el último día incluido como en las tarifas publicadas: no se copian al borrador.
    return {id,...(p.request_id?{created:true}:{}),...(p.archived_at?{archived:true}:{}),sku:d.ID_Producto,name:d.Nombre_Comercial,category:d.Categoria,material:d.Material??'',finish:d.Acabado_Color??'',dimensions:d.Medidas_cm??'',revision:edits[id]?.revision??0,prices:edits[id]?.prices??[],prices_base:edits[id]?.prices_base??[],...(rates.length?{unit:rates[0].unit,rates:rates.map((r:any)=>({city:r.city,unit:r.unit,amount_cop:String(r.amount_minor),valid_from:r.valid_from,valid_until:new Date(Date.parse(r.valid_until)-86400000).toISOString().slice(0,10),...(r.is_test?{test:true}:{})}))}:{}),description:[d.Material,d.Acabado_Color,d.Medidas_cm].filter(Boolean).join(' · '),review_required:refs.some((i:any)=>i.match_status==='ambiguous'||i.duplicate_content),images:refs.map((i:any)=>({url:urls.get(i.storage_key)??null,ambiguous:i.match_status==='ambiguous'}))};
  })};
}
