import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCatalogEdit} from '../src/catalog-editor.ts';
import {adminService} from '../src/admin.ts';
const price=(year)=>({city:'Bogotá',unit:'m2',amount_cop:'85000',valid_from:`${year}-01-01`,valid_until:`${year+1}-01-01`});
const draft={revision:0,name:'Piso',category:'Pisos',material:'Porcelanato',finish:'Blanco',dimensions:'60x60',prices:[price(2026),price(2028)]};
test('price drafts keep separate years, reject overlaps and noninteger currency',()=>{
 assert.equal(validateCatalogEdit(draft),true);
 assert.equal(validateCatalogEdit({...draft,prices:[price(2026),price(2026)]}),false);
 assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),city:' bogotá '},price(2026)]}),false);
 for(const amount of ['-1','85000.50','85.000','1e6',''])assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),amount_cop:amount}]}),false);
 assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),valid_from:'2026-02-30'}]}),false);
});

const actor='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',batch='90000000-0000-4000-8000-000000000001',origin='https://example.supabase.co';
const admin=adminService(origin,'sb_secret_test',origin);

test('the private draft remembers which prices it started from',()=>{
 for(const base of [undefined,[],[price(2027)]])assert.equal(validateCatalogEdit({...draft,prices_base:base}),true);
 for(const base of [7,'v1',[price(2027),price(2027)],[{...price(2027),amount_cop:'mil'}]])assert.equal(validateCatalogEdit({...draft,prices_base:base}),false);
 // El borrador más grande que admite el editor cabe en el límite de la base (32 KB).
 const full=Array.from({length:30},(_,i)=>({...price(2027+i),city:'Barranquilla',unit:'unit',amount_cop:'9'.repeat(12),test:false}));
 const text='ñ'.repeat(500),largest={revision:99999,name:text,category:text,material:text,finish:text,dimensions:text,prices:full,prices_base:full};
 assert.equal(validateCatalogEdit(largest),true);
 assert.ok(Buffer.byteLength(JSON.stringify(largest,null,1))<32768);
});

test('saving a reference sends its prices to the ones the quotation uses',async t=>{
 const api=t.mock.method(globalThis,'fetch',async()=>Response.json({status:'ok',version:'v2',prices:[price(2027)]}));
 assert.deepEqual(await admin.referencePrices(actor,batch+':5'),{version:'v2',prices:[price(2027)]});
 assert.match(String(api.mock.calls[0].arguments[0]),/rpc\/get_catalog_reference_prices$/);
 assert.deepEqual(JSON.parse(api.mock.calls[0].arguments[1].body),{p_actor_id:actor,p_batch_id:batch,p_source_row:5});
 const next=[{...price(2026),test:true},price(2027)];
 assert.deepEqual(await admin.publishReferencePrices(actor,batch+':5','v1',next),{version:'v2',prices:[price(2027)]});
 assert.match(String(api.mock.calls[1].arguments[0]),/rpc\/publish_catalog_reference_prices$/);
 assert.deepEqual(JSON.parse(api.mock.calls[1].arguments[1].body),{p_actor_id:actor,p_batch_id:batch,p_source_row:5,p_expected_version:'v1',p_prices:next});
});

test('prices that cannot be quoted never reach the database',async t=>{
 const api=t.mock.method(globalThis,'fetch',async()=>Response.json({status:'ok'}));
 const wrong=[[{...price(2027),amount_cop:'0'}],[price(2027),price(2027)],[price(2027),{...price(2028),unit:'ml'}],[{...price(2027),test:'si'}],'x',null];
 for(const prices of wrong)await assert.rejects(admin.publishReferencePrices(actor,batch+':5','v1',prices),{status:400,code:'INVALID_CATALOG_EDIT'});
 for(const id of [batch,batch+':0',batch+':5;drop','x:5'])await assert.rejects(admin.referencePrices(actor,id),{status:400,code:'INVALID_CATALOG_EDIT'});
 await assert.rejects(admin.publishReferencePrices(actor,batch+':5',undefined,[]),{status:400,code:'INVALID_CATALOG_EDIT'});
 assert.equal(api.mock.callCount(),0);
});

test('each refusal of the database reaches the editor with its reason',async t=>{
 const api=t.mock.method(globalThis,'fetch',async()=>Response.json({}));
 for(const [status,http,code] of [['forbidden',403,'ADMIN_REQUIRED'],['not_found',404,'REFERENCE_NOT_FOUND'],['version_conflict',409,'CATALOG_PRICES_CONFLICT'],['price_overlap',400,'INVALID_CATALOG_EDIT'],['invalid_price',400,'INVALID_CATALOG_EDIT'],['otro',503,'ADMIN_BACKEND_UNAVAILABLE']]){
  api.mock.mockImplementation(async()=>Response.json({status}));
  await assert.rejects(admin.publishReferencePrices(actor,batch+':5','v1',[price(2027)]),{status:http,code});
 }
 api.mock.mockImplementation(async()=>Response.json({},{status:500}));
 await assert.rejects(admin.referencePrices(actor,batch+':5'),{status:503,code:'ADMIN_BACKEND_UNAVAILABLE'});
});
