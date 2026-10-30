import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { uuid, validDate } from './domain.ts';

export type CatalogPriceDraft={city:string;unit:'unit'|'m2';amount_cop:string;valid_from:string;valid_until:string};
export type CatalogEdit={revision:number;name:string;category:string;material:string;finish:string;dimensions:string;prices:CatalogPriceDraft[]};
export class CatalogEditError extends Error { status:number;code:string;constructor(status:number,code:string){super(code);this.status=status;this.code=code;} }
export function validateCatalogEdit(value:unknown):value is CatalogEdit {
 if(!value||typeof value!=='object')return false;
 const d=value as CatalogEdit;
 if(!Number.isSafeInteger(d.revision)||d.revision<0||!['name','category','material','finish','dimensions'].every(k=>typeof d[k as keyof CatalogEdit]==='string'&&(d[k as keyof CatalogEdit] as string).length<=500)||!d.name.trim()||!d.category.trim()||!Array.isArray(d.prices)||d.prices.length>30)return false;
 return d.prices.every((p,i)=>p&&typeof p.city==='string'&&!!p.city.trim()&&p.city.length<=100&&['unit','m2'].includes(p.unit)&&typeof p.amount_cop==='string'&&/^(0|[1-9]\d{0,11})$/.test(p.amount_cop)&&validDate(p.valid_from)&&validDate(p.valid_until)&&p.valid_until>p.valid_from&&!d.prices.slice(0,i).some(a=>a.city.trim().toLowerCase()===p.city.trim().toLowerCase()&&p.valid_from<a.valid_until&&a.valid_from<p.valid_until));
}
// Development-only, user-scoped drafts. Source staging and approved tariffs stay separate.
// Synchronous atomic replace serializes this single local Next process; not a multi-server store.
export function catalogEditor(directory:string,owner:string) {
 if(!uuid(owner))throw new CatalogEditError(401,'UNAUTHENTICATED');
 const file=resolve(directory,`${owner}.json`);
 function read():Record<string,CatalogEdit>{try{return JSON.parse(readFileSync(file,'utf8'));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return {};throw e;}}
 return {
  read,
  save(id:string,input:unknown){
   if(!/^[0-9a-f-]{36}:[0-9]{1,4}$/i.test(id)||!validateCatalogEdit(input))throw new CatalogEditError(400,'INVALID_CATALOG_EDIT');
   const data=read();if((data[id]?.revision??0)!==input.revision)throw new CatalogEditError(409,'CATALOG_REVISION_CONFLICT');
   const record={...input,revision:input.revision+1};
   data[id]=record;mkdirSync(directory,{recursive:true});
   const temp=`${file}.${crypto.randomUUID()}.tmp`;writeFileSync(temp,JSON.stringify(data),{flag:'wx',mode:0o600});renameSync(temp,file);
   return record;
  }
 };
}
