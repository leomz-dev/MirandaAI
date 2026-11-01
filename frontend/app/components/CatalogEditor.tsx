'use client';
import { useState } from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {integrationRequest} from '../lib/integration';
type Price={city:string;unit:'unit'|'m2';amount_cop:string;valid_from:string;valid_until:string};
export type EditableProduct={id:string;sku:string;name:string;category:string;material?:string;finish?:string;dimensions?:string;revision?:number;prices?:Price[]};
export function CatalogEditor({product,client,onClose,onSaved}:{product:EditableProduct;client:SupabaseClient;onClose:()=>void;onSaved:(value:EditableProduct)=>void}){
 const [draft,setDraft]=useState({revision:product.revision??0,name:product.name,category:product.category,material:product.material??'',finish:product.finish??'',dimensions:product.dimensions??'',prices:product.prices??[]});
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 function patchPrice(index:number,patch:Partial<Price>){setDraft(d=>({...d,prices:d.prices.map((p,i)=>i===index?{...p,...patch}:p)}));}
 return <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-product-title"><form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{
 const saved=await integrationRequest<typeof draft>(client,'catalog/product-drafts',{id:product.id,draft});onSaved({...product,...saved});
 }catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.');}finally{setBusy(false);}}} className="mx-auto max-w-3xl space-y-4 rounded-2xl bg-white p-6">
 <h2 id="edit-product-title" className="text-xl font-bold">Editar {product.sku}</h2>
 <p className="text-sm text-slate-600">Borrador local de tu usuario. Los precios quedan pendientes de aprobación y no se aplican a cotizaciones.</p>
 <fieldset disabled={busy} className="space-y-4"><div className="grid gap-3 md:grid-cols-2">{(['name','category','material','finish','dimensions'] as const).map((key,i)=><label key={key} className="text-sm">{['Nombre','Categoría','Material','Acabado / color','Medidas'][i]}<input required={key==='name'||key==='category'} maxLength={500} value={draft[key]} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))} className="mt-1 block w-full rounded border p-2"/></label>)}</div>
 <h3 className="font-bold">Precios base por vigencia</h3><p className="text-xs text-slate-600">COP por unidad o m². «Hasta» es la fecha desde la que deja de aplicar. Puedes configurar 2026 y 2028 por separado; no se extrapolan tarifas.</p>
 {draft.prices.map((price,index)=><fieldset key={index} className="grid gap-3 rounded-lg border p-3 md:grid-cols-2"><legend className="px-1 text-sm">Tarifa {index+1}</legend>
 <label className="text-sm">Ciudad<input required maxLength={100} value={price.city} onChange={e=>patchPrice(index,{city:e.target.value})} className="mt-1 block w-full rounded border p-2"/></label>
 <label className="text-sm">Cobro por<select value={price.unit} onChange={e=>patchPrice(index,{unit:e.target.value as Price['unit']})} className="mt-1 block w-full rounded border p-2"><option value="unit">Unidad</option><option value="m2">Metro cuadrado (m²)</option></select></label>
 <label className="text-sm">Precio base (COP)<input required inputMode="numeric" pattern="(0|[1-9][0-9]{0,11})" placeholder="Ej. 85000" value={price.amount_cop} onChange={e=>patchPrice(index,{amount_cop:e.target.value})} className="mt-1 block w-full rounded border p-2"/><span className="text-xs">Pesos enteros, sin separadores.</span></label>
 <label className="text-sm">Desde<input required type="date" value={price.valid_from} onChange={e=>patchPrice(index,{valid_from:e.target.value})} className="mt-1 block w-full rounded border p-2"/></label>
 <label className="text-sm">Hasta (exclusiva)<input required type="date" min={price.valid_from} value={price.valid_until} onChange={e=>patchPrice(index,{valid_until:e.target.value})} className="mt-1 block w-full rounded border p-2"/></label>
 <button type="button" onClick={()=>setDraft(d=>({...d,prices:d.prices.filter((_,i)=>i!==index)}))} className="text-sm underline">Quitar tarifa del borrador</button></fieldset>)}
 <button type="button" disabled={draft.prices.length>=30} onClick={()=>setDraft(d=>({...d,prices:[...d.prices,{city:'',unit:'unit',amount_cop:'',valid_from:'',valid_until:''}]}))} className="rounded border p-2">Añadir vigencia</button>
 </fieldset>
 {error&&<p role="alert" className="rounded bg-red-50 p-3 text-sm">{error} Los cambios siguen en este formulario.</p>}
 <div className="flex gap-3"><button disabled={busy} className="rounded bg-amber-300 p-3">{busy?'Guardando…':'Guardar borrador local'}</button><button type="button" disabled={busy} onClick={()=>{if(window.confirm('¿Cerrar el formulario y descartar los cambios sin guardar?'))onClose();}} className="rounded border p-3">Cerrar</button></div>
 </form></div>;
}
