import {uuid} from './domain.ts';
export type RoomSelection={product_id:string;quantity:string;unit:'unit'|'m2';target:string};
export type RoomConfiguration={expected_revision:number;source_revision:number;expected_project_revision:number;selection:RoomSelection[];photo_key:string|null};
export class RoomError extends Error{status:number;code:string;constructor(status:number,code:string){super(code);this.status=status;this.code=code;}}
export function validRoomConfiguration(v:unknown):v is RoomConfiguration{
 if(!v||typeof v!=='object')return false;const d=v as RoomConfiguration;
 return Number.isSafeInteger(d.expected_project_revision)&&d.expected_project_revision>0&&Number.isSafeInteger(d.expected_revision)&&d.expected_revision>=0&&Number.isSafeInteger(d.source_revision)&&d.source_revision>0&&(d.photo_key===null||typeof d.photo_key==='string')&&Array.isArray(d.selection)&&d.selection.length<=20&&new Set(d.selection.map(s=>s?.product_id)).size===d.selection.length&&d.selection.every(s=>s&&typeof s.product_id==='string'&&/^[0-9a-f-]{36}:\d{1,4}$/i.test(s.product_id)&&['unit','m2'].includes(s.unit)&&typeof s.quantity==='string'&&/^\d{1,6}(\.\d{1,3})?$/.test(s.quantity)&&Number(s.quantity)>0&&(s.unit!=='unit'||Number.isInteger(Number(s.quantity)))&&typeof s.target==='string'&&!!s.target.trim()&&s.target.length<=80);
}
export function roomService(origin:string,secret:string){
 if(origin!=='https://development.example.test'||!secret.startsWith('sb_secret_'))throw new RoomError(503,'ROOM_STORAGE_NOT_CONFIGURED');
 async function api(path:string,body?:unknown){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{apikey:secret,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw new RoomError(503,'ROOM_STORAGE_NOT_CONFIGURED');return r.json();}
 function photoPath(key:unknown,owner:string,room:string){return typeof key==='string'&&new RegExp(`^${owner}/${room}/[0-9a-f-]{36}\\.(jpg|png)$`).test(key);}
 async function sign(key:string){const d=await api(`/storage/v1/object/sign/room-draft-photos/${key}`,{expiresIn:600});return `${origin}/storage/v1${d.signedURL}`;}
 return {
 async get(owner:string,room:string){const rows=await api(`/rest/v1/room_configuration_drafts?room_id=eq.${room}&owner_id=eq.${owner}&select=*&limit=1`);const record=rows[0]??null;return {record,photo_url:record?.snapshot.photo_key?await sign(record.snapshot.photo_key):null};},
 async upload(owner:string,room:string,input:any){if(!['image/jpeg','image/png'].includes(input?.mime_type)||!Number.isInteger(input.size_bytes)||input.size_bytes<1||input.size_bytes>12582912)throw new RoomError(400,'INVALID_ROOM_PHOTO');const key=`${owner}/${room}/${crypto.randomUUID()}.${input.mime_type==='image/png'?'png':'jpg'}`;const d=await api(`/storage/v1/object/upload/sign/room-draft-photos/${key}`,{});return {photo_key:key,upload_url:`${origin}/storage/v1${d.url}`};},
 async save(owner:string,room:string,input:unknown){
  if(!uuid(owner)||!uuid(room)||!validRoomConfiguration(input))throw new RoomError(400,'INVALID_ROOM_CONFIGURATION');
  if(input.photo_key&&!photoPath(input.photo_key,owner,room))throw new RoomError(400,'INVALID_ROOM_PHOTO');
  // These are staging references only, never approved render inputs or tariff authority.
  const products=await api('/rest/v1/catalog_import_staging?select=batch_id,source_row,product_data&limit=1000');
  const selection=input.selection.map(s=>{const p=products.find((p:any)=>`${p.batch_id}:${p.source_row}`===s.product_id);if(!p)throw new RoomError(400,'INVALID_ROOM_CONFIGURATION');return {...s,sku:p.product_data.ID_Producto,name:p.product_data.Nombre_Comercial,approval:'pending_review'};});
  if(input.photo_key){
   const r=await fetch(`${origin}/storage/v1/object/authenticated/room-draft-photos/${input.photo_key}`,{headers:{apikey:secret},signal:AbortSignal.timeout(15000)});
   if(!r.ok||Number(r.headers.get('content-length'))>12582912)throw new RoomError(400,'INVALID_ROOM_PHOTO');
   const bytes=new Uint8Array(await r.arrayBuffer());
   const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
   if(!bytes.length||bytes.length>12582912||!(input.photo_key.endsWith('.jpg')?jpeg:png))throw new RoomError(400,'INVALID_ROOM_PHOTO');
  }
  const visits=await api(`/rest/v1/project_visits?id=eq.${room}&owner_id=eq.${owner}&select=project_id&limit=1`);
  if(!visits[0])throw new RoomError(404,'NOT_FOUND');
  const projects=await api(`/rest/v1/projects?id=eq.${visits[0].project_id}&owner_id=eq.${owner}&select=revision,city,execution_date&limit=1`);
  if(!projects[0])throw new RoomError(404,'NOT_FOUND');
  const project=projects[0];
  if(project.revision!==input.expected_project_revision)throw new RoomError(409,'REVISION_CONFLICT');
  const result=await api('/rest/v1/rpc/save_room_configuration_draft',{p_owner_id:owner,p_room_id:room,p_expected_revision:input.expected_revision,p_source_revision:input.source_revision,p_snapshot:{photo_key:input.photo_key,selection,project_revision:project.revision,city:project.city,execution_date:project.execution_date}});
  if(!['saved','replayed'].includes(result.status))throw new RoomError(result.status==='not_found'?404:409,result.status==='source_revision_conflict'?'REVISION_CONFLICT':'ROOM_REVISION_CONFLICT');
  return {...result,photo_url:input.photo_key?await sign(input.photo_key):null};
 }
 };
}
