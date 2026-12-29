import { validDate } from './domain.ts';
import type { GeneralItem } from './general-prices.ts';

export type CatalogPriceDraft={city:string;unit:'unit'|'m2'|'ml';amount_cop:string;valid_from:string;valid_until:string;/** Inventado para probar: la cotización lo avisa. */test?:boolean};
/** `prices` son cambios de precio que aún no usa la cotización, hechos a partir de las tarifas `prices_base`. */
export type CatalogEdit={revision:number;prices_base?:CatalogPriceDraft[];name:string;category:string;material:string;finish:string;dimensions:string;prices:CatalogPriceDraft[]};
export class CatalogEditError extends Error { status:number;code:string;constructor(status:number,code:string){super(code);this.status=status;this.code=code;} }
export function validateCatalogEdit(value:unknown):value is CatalogEdit {
 if(!value||typeof value!=='object')return false;
 const d=value as CatalogEdit;
 if(!Number.isSafeInteger(d.revision)||d.revision<0||!['name','category','material','finish','dimensions'].every(k=>typeof d[k as keyof CatalogEdit]==='string'&&(d[k as keyof CatalogEdit] as string).length<=500)||!d.name.trim()||!d.category.trim()||d.prices_base!==undefined&&!validPrices(d.prices_base))return false;
 return validPrices(d.prices);
}
const validPrices=(prices:unknown):prices is CatalogPriceDraft[]=>Array.isArray(prices)&&prices.length<=30&&prices.every((p,i)=>p&&typeof p.city==='string'&&!!p.city.trim()&&p.city.length<=100&&['unit','m2','ml'].includes(p.unit)&&typeof p.amount_cop==='string'&&/^(0|[1-9]\d{0,11})$/.test(p.amount_cop)&&validDate(p.valid_from)&&validDate(p.valid_until)&&p.valid_until>p.valid_from&&(p.test===undefined||typeof p.test==='boolean')&&!prices.slice(0,i).some(a=>a.city.trim().toLowerCase()===p.city.trim().toLowerCase()&&p.valid_from<a.valid_until&&a.valid_from<p.valid_until));
/** Precio de un acabado base en una ciudad: por m², o cerrado para un metraje. */
export type BaseFinishPrice={item:GeneralItem;finish:string;amount_cop:string;valid_from:string;valid_until:string;test?:boolean};
export const publishableBasePrices=(prices:unknown,byArea:boolean):prices is BaseFinishPrice[]=>Array.isArray(prices)&&prices.length<=200&&prices.every((p,i)=>p&&(['muros','pintura','cielo_raso'].includes(p.item)||byArea&&p.item==='piso')&&typeof p.finish==='string'&&/^[a-z0-9_]{1,40}$/.test(p.finish)&&typeof p.amount_cop==='string'&&/^[1-9]\d{0,11}$/.test(p.amount_cop)&&validDate(p.valid_from)&&validDate(p.valid_until)&&p.valid_until>p.valid_from&&(p.test===undefined||typeof p.test==='boolean')&&!prices.slice(0,i).some(a=>a.item===p.item&&a.finish===p.finish&&p.valid_from<a.valid_until&&a.valid_from<p.valid_until));
/** Tarifas que ya puede usar la cotización: con importe y una sola unidad para toda la referencia. */
export const publishablePrices=(prices:unknown):prices is CatalogPriceDraft[]=>validPrices(prices)&&prices.every(p=>p.amount_cop!=='0'&&p.unit===prices[0].unit);
