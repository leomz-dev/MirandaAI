import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogPreview} from '../src/catalog-preview.ts';
test('staging filters and facets precede pagination; cache does not share user edits',async()=>{
 const original=globalThis.fetch;let indexReads=0;
 globalThis.fetch=async url=>{if(String(url).includes('catalog_import_staging')){indexReads++;return Response.json([{batch_id:'batch',source_row:1,product_data:{ID_Producto:'B',Nombre_Comercial:'Zinc',Categoria:'Piso',Material:'Piedra',Acabado_Color:'Mate'}},{batch_id:'batch',source_row:2,product_data:{ID_Producto:'A',Nombre_Comercial:'Alba',Categoria:'Muro',Material:'Madera',Acabado_Color:'Claro'}}]);}if(String(url).includes('catalog_image_import_staging'))return Response.json([]);throw new Error('Unexpected request');};
 try{const origin='https://dev.example.supabase.co';const key='sb_secret_test_fixture';const a=await catalogPreview(origin,key,'',0,{'batch:1':{name:'Own edit',category:'Piso',material:'Piedra',finish:'Mate',dimensions:'',prices:[],revision:1}},{category:'Piso',sort:'name'},origin);assert.equal(a.total,1);assert.equal(a.items[0].name,'Own edit');assert.deepEqual(a.facets.category,['Muro','Piso']);const b=await catalogPreview(origin,key,'',0,{}, {sort:'name'},origin);assert.equal(b.items[0].name,'Alba');assert.equal(b.items[1].name,'Zinc');assert.equal(indexReads,1);}finally{globalThis.fetch=original;}
});
test('review references carry their loaded rates, a private draft stays editable and prices are optional',async t=>{
 const origin='https://rates.example.supabase.co';
 const row=n=>({batch_id:'batch',source_row:n,product_data:{ID_Producto:'LAV-001',Nombre_Comercial:`Ref ${n}`,Categoria:'Piso',Material:'Piedra',Acabado_Color:'Mate'}});
 const rate={batch_id:'batch',source_row:1,city:'Barranquilla',unit:'m2',amount_minor:89000,valid_from:'2027-01-01',valid_until:'2028-01-01',is_test:true};
 t.mock.method(globalThis,'fetch',async url=>{const u=String(url);
  if(u.includes('/catalog_reference_prices?')){assert.match(u,/status=eq\.published/);return Response.json([rate]);}
  return Response.json(u.includes('/catalog_import_staging?')?[row(1),row(2)]:[]);});
 // Módulo aparte: el índice en memoria de la prueba anterior no debe contar aquí.
 const {catalogPreview:fresh}=await import('../src/catalog-preview.ts?rates');
 const load=async edits=>(await fresh(origin,'sb_secret_test_fixture','',0,edits,{sort:'name'},origin)).items;
 const [first,second]=await load({});
 // La tarifa muestra el último día incluido y no se copia al borrador del editor.
 assert.deepEqual(first.rates,[{city:'Barranquilla',unit:'m2',amount_cop:'89000',valid_from:'2027-01-01',valid_until:'2027-12-31',test:true}]);
 assert.deepEqual(first.prices,[]);
 assert.equal(first.unit,'m2');
 // Mismo código, otra fila: no hereda el precio.
 assert.equal(second.rates,undefined);assert.deepEqual(second.prices,[]);
 const draft=[{city:'Cali',unit:'m2',amount_cop:'1',valid_from:'2027-01-01',valid_until:'2028-01-01'}];
 const [edited]=await load({'batch:1':{name:'Ref 1',category:'Piso',material:'Piedra',finish:'Mate',dimensions:'',prices:draft,revision:1}});
 assert.deepEqual(edited.prices,draft);assert.equal(edited.rates[0].amount_cop,'89000');
});
test('a search that began before a price was saved does not bring the old one back',async t=>{
 const origin='https://refresh.example.supabase.co';let amount=78400,release;
 const held=new Promise(done=>{release=done;});
 t.mock.method(globalThis,'fetch',async url=>{const u=String(url);
  if(u.includes('/catalog_reference_prices?')){const row={batch_id:'batch',source_row:1,city:'Cali',unit:'m2',amount_minor:amount,valid_from:'2027-01-01',valid_until:'2028-01-01',is_test:false};if(amount===78400)await held;return Response.json([row]);}
  return Response.json(u.includes('/catalog_import_staging?')?[{batch_id:'batch',source_row:1,product_data:{ID_Producto:'PIS-010',Nombre_Comercial:'Piso',Categoria:'Piso'}}]:[]);});
 const {catalogPreview:fresh,refreshCatalogIndex}=await import('../src/catalog-preview.ts?refresh');
 const price=async()=>(await fresh(origin,'sb_secret_test_fixture','',0,{},{},origin)).items[0].rates[0].amount_cop;
 const early=price();
 await new Promise(done=>setImmediate(done));
 amount=90000;refreshCatalogIndex();
 assert.equal(await price(),'90000');
 release();assert.equal(await early,'78400');
 assert.equal(await price(),'90000');
});
