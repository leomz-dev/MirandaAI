import { validDate } from './domain.ts';

export type CatalogPriceDraft={city:string;unit:'unit'|'m2'|'ml';amount_cop:string;valid_from:string;valid_until:string};
export type CatalogEdit={revision:number;name:string;category:string;material:string;finish:string;dimensions:string;prices:CatalogPriceDraft[]};
export class CatalogEditError extends Error { status:number;code:string;constructor(status:number,code:string){super(code);this.status=status;this.code=code;} }
export function validateCatalogEdit(value:unknown):value is CatalogEdit {
 if(!value||typeof value!=='object')return false;
 const d=value as CatalogEdit;
 if(!Number.isSafeInteger(d.revision)||d.revision<0||!['name','category','material','finish','dimensions'].every(k=>typeof d[k as keyof CatalogEdit]==='string'&&(d[k as keyof CatalogEdit] as string).length<=500)||!d.name.trim()||!d.category.trim()||!Array.isArray(d.prices)||d.prices.length>30)return false;
 return d.prices.every((p,i)=>p&&typeof p.city==='string'&&!!p.city.trim()&&p.city.length<=100&&['unit','m2','ml'].includes(p.unit)&&typeof p.amount_cop==='string'&&/^(0|[1-9]\d{0,11})$/.test(p.amount_cop)&&validDate(p.valid_from)&&validDate(p.valid_until)&&p.valid_until>p.valid_from&&!d.prices.slice(0,i).some(a=>a.city.trim().toLowerCase()===p.city.trim().toLowerCase()&&p.valid_from<a.valid_until&&a.valid_from<p.valid_until));
}
