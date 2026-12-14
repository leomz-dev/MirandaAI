import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePrice, renderFingerprint, validateRender } from '../src/domain.ts';
import { handleApi } from '../src/api.ts';
const owner = '00000000-0000-4000-8000-000000000001';
const room = '20000000-0000-4000-8000-000000000001';
const product = '30000000-0000-4000-8000-000000000001';
const project = '10000000-0000-4000-8000-000000000001';
const rates = [2026,2028].map(year => ({ id:String(year),product_id:product,city:'Bogotá',currency:'COP',status:'published',valid_from:`${year}-01-01`,valid_until:`${year+1}-01-01`,unit_amount_minor:String(year) }));
test('execution year uses its approved tariff, never extrapolates', () => {
 assert.equal(resolvePrice(rates,product,'Bogotá','2026-12-31').price.id,'2026');
 assert.equal(resolvePrice(rates,product,'Bogotá','2028-06-01').price.id,'2028');
 assert.equal(resolvePrice(rates,product,'Bogotá','2027-01-01').status,'price_not_found');
 assert.equal(resolvePrice(rates,product,'Cali','2028-01-01').status,'price_not_found');
 assert.equal(resolvePrice(rates,product,'Bogotá','2028-02-31').status,'execution_date_required');
 assert.equal(resolvePrice([...rates,rates[1]],product,'Bogotá','2028-01-01').status,'ambiguous_price');
});
const input = { room_id:room,source_revision:1,input_assets:[{ asset_id:project,role:'room_photo',sha256:'a'.repeat(64) }],selection:[{ product_id:product,target_region:'floor' }],instructions:'Conservar geometría' };
test('render validator and canonical fingerprint bind source revision',async () => {
 assert.ok(validateRender(input)); assert.equal(validateRender({...input,source_revision:0}),false);
 assert.equal(validateRender({...input,input_assets:[{...input.input_assets[0],asset_id:'https://unsafe'}]}),false);
 assert.equal(await renderFingerprint(input), await renderFingerprint(structuredClone(input)));
 assert.notEqual(await renderFingerprint(input),await renderFingerprint({...input,source_revision:2}));
});
const config = {url:'http://127.0.0.1:54321',key:'sb_publishable_local_test'};
function mock() { return async url => Response.json(url.endsWith('/rpc/current_user_role') ? 'asesor' : url.includes('/auth/') ? {id:owner} : [{id:room,owner_id:owner,revision:1}]); }
const req = (path,body) => new Request(`http://localhost/api/v1/${path}`,{method:body ? 'POST':'GET',headers:{Authorization:'Bearer fake-test-token','Content-Type':'application/json','Idempotency-Key':project},...(body ? {body:JSON.stringify(body)}:{})});
test('endpoints reject unauthenticated calls and keep unconfigured provider closed',async () => {
 assert.equal((await handleApi(new Request('http://localhost'),['catalog','products'],config)).status,401);
 const r=await handleApi(req(`rooms/${room}/render-jobs`,input),['rooms',room,'render-jobs'],config,{fetcher:mock()});
 assert.equal(r.status,503); assert.equal((await r.json()).error.code,'RENDER_NOT_CONFIGURED');
});
test('ownership and revision verified before queue injection', async () => {
 let called=false;
 const queue={enqueue:async () => {called=true;return {job_id:project,status:'queued'};}};
 const r=await handleApi(req(`rooms/${room}/render-jobs`,{...input,source_revision:2}),['rooms',room,'render-jobs'],config,{fetcher:mock(),queue});
 assert.equal(r.status,409); assert.equal(called,false);
 const denied=await handleApi(req(`rooms/${room}/render-jobs`,input),['rooms',room,'render-jobs'],config,{fetcher:async url=>Response.json(url.endsWith('/rpc/current_user_role') ? 'asesor' : url.includes('/auth/')?{id:owner}:[{id:room,owner_id:project,revision:1}]),queue});
 assert.equal(denied.status,404); assert.equal(called,false);
});
test('JSON size bound stops large requests',async () => {
 const r=await handleApi(req('assets/upload-intents',{text:'x'.repeat(40000)}),['assets','upload-intents'],config,{fetcher:mock()});
 assert.equal(r.status,413);
});
test('15 simultaneous clients stay isolated (mock transport, not capacity benchmark)',async () => {
 const results=await Promise.all(Array.from({length:15},()=>handleApi(req('catalog/products'),['catalog','products'],config,{fetcher:mock()})));
 assert.equal(results.length,15); assert.ok(results.every(r=>r.status===503));
 assert.equal(new Set(results.map(r=>r.headers.get('x-request-id'))).size,15);
});
