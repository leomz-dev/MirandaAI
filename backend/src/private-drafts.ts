import {uuid} from './domain.ts';
import {isAllowedSupabaseOrigin} from './config.ts';
import {validateCatalogEdit,CatalogEditError,type CatalogEdit} from './catalog-editor.ts';
import {validQuotationRequest} from './quotations.ts';
const isCatalogDraftKey=(key:string)=>uuid(key)||/^[0-9a-f-]{36}:\d{1,4}$/i.test(key);
const validPhoto=(owner:string,key:string,photo:unknown)=>uuid(owner)&&uuid(key)&&typeof photo==='string'&&new RegExp(`^${owner}/${key}/[0-9a-f-]{36}\\.(jpg|png)$`).test(photo);
export function privateDraftService(origin:string,secret:string,allowedOrigin?:string){
 if(!isAllowedSupabaseOrigin(origin,allowedOrigin)||!secret.startsWith('sb_secret_'))throw new CatalogEditError(503,'PRIVATE_DRAFTS_NOT_CONFIGURED');
 async function api(path:string,body?:unknown){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{apikey:secret,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw new CatalogEditError(503,'PRIVATE_DRAFTS_NOT_CONFIGURED');return r.json();}
 const path=(owner:string,kind:string,key?:string)=>'/rest/v1/workspace_private_drafts?'+new URLSearchParams({owner_id:`eq.${owner}`,kind:`eq.${kind}`,select:'*',...(key?{draft_key:`eq.${key}`}:{})});
 async function get(owner:string,kind:string,key:string){const rows=await api(path(owner,kind,key));const record=rows[0]??null;const reference_urls:Record<string,string>={};if(kind==='image_plan'&&record){await Promise.allSettled((record.payload.references??[]).map(async(r:any)=>{if(!validPhoto(owner,key,r.photo_key))return;const signed=await api(`/storage/v1/object/sign/room-draft-photos/${r.photo_key}`,{expiresIn:600});reference_urls[r.photo_key]=`${origin}/storage/v1${signed.signedURL}`;}));}return {record,reference_urls};}
 async function save(owner:string,kind:string,key:string,input:any){
  if(!uuid(owner)||!['catalog_product','image_plan','quotation_terms'].includes(kind)||!Number.isSafeInteger(input?.expected_revision)||input.expected_revision<0)throw new CatalogEditError(400,'INVALID_PRIVATE_DRAFT');
  const payload=input.payload;
  if(kind==='catalog_product'){
   if(!isCatalogDraftKey(key)||!validateCatalogEdit({...payload,revision:input.expected_revision}))throw new CatalogEditError(400,'INVALID_CATALOG_EDIT');
  }else if(kind==='quotation_terms'){
   // Descuento e IVA del proyecto: las mismas reglas que al cotizar.
   if(!payload||Object.keys(payload).some(k=>!['discount','iva'].includes(k))||!validQuotationRequest({...payload,project_id:key}))throw new CatalogEditError(400,'INVALID_PRIVATE_DRAFT');
  }else if(!uuid(key)||!payload||typeof payload.instructions!=='string'||payload.instructions.length>2000||!Array.isArray(payload.references)||payload.references.length>6||!payload.references.every((r:any)=>r&&typeof r.name==='string'&&r.name.length<=255&&typeof r.sha256==='string'&&/^[0-9a-f]{64}$/.test(r.sha256)&&validPhoto(owner,key,r.photo_key)))throw new CatalogEditError(400,'INVALID_PRIVATE_DRAFT');
  const r=await api('/rest/v1/rpc/save_workspace_private_draft',{p_owner_id:owner,p_kind:kind,p_draft_key:key,p_expected_revision:input.expected_revision,p_payload:payload});
  if(!['saved','replayed'].includes(r.status))throw new CatalogEditError(r.status==='not_found'?404:r.status==='validation_error'?400:409,r.status==='revision_conflict'?'PRIVATE_DRAFT_REVISION_CONFLICT':'INVALID_PRIVATE_DRAFT');
  return r;
 }
 return {get,save,
  async catalog(owner:string):Promise<Record<string,CatalogEdit>>{const rows=await api(path(owner,'catalog_product'));return Object.fromEntries(rows.filter((r:any)=>validateCatalogEdit({...r.payload,revision:r.revision})).map((r:any)=>[r.draft_key,{...r.payload,revision:r.revision}]));},
  async saveCatalog(owner:string,key:string,input:unknown){if(!validateCatalogEdit(input))throw new CatalogEditError(400,'INVALID_CATALOG_EDIT');const {revision,...payload}=input;const r=await save(owner,'catalog_product',key,{expected_revision:revision,payload});return {...r.record.payload,revision:r.record.revision};}
 };
}
