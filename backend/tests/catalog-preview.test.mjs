import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogPreview} from '../src/catalog-preview.ts';
test('staging filters and facets precede pagination; cache does not share user edits',async()=>{
 const original=globalThis.fetch;let indexReads=0;
 globalThis.fetch=async url=>{if(String(url).includes('catalog_import_staging')){indexReads++;return Response.json([{batch_id:'batch',source_row:1,product_data:{ID_Producto:'B',Nombre_Comercial:'Zinc',Categoria:'Piso',Material:'Piedra',Acabado_Color:'Mate'}},{batch_id:'batch',source_row:2,product_data:{ID_Producto:'A',Nombre_Comercial:'Alba',Categoria:'Muro',Material:'Madera',Acabado_Color:'Claro'}}]);}if(String(url).includes('catalog_image_import_staging'))return Response.json([]);throw new Error('Unexpected request');};
 try{const origin='https://dev.example.supabase.co';const key='sb_secret_test_fixture';const a=await catalogPreview(origin,key,'',0,{'batch:1':{name:'Own edit',category:'Piso',material:'Piedra',finish:'Mate',dimensions:'',prices:[],revision:1}},{category:'Piso',sort:'name'},origin);assert.equal(a.total,1);assert.equal(a.items[0].name,'Own edit');assert.deepEqual(a.facets.category,['Muro','Piso']);const b=await catalogPreview(origin,key,'',0,{}, {sort:'name'},origin);assert.equal(b.items[0].name,'Alba');assert.equal(b.items[1].name,'Zinc');assert.equal(indexReads,1);}finally{globalThis.fetch=original;}
});
