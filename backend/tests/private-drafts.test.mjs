import test from 'node:test';
import assert from 'node:assert/strict';
import {privateDraftService} from '../src/private-drafts.ts';
import {handleApi} from '../src/api.ts';
const owner='00000000-0000-4000-8000-000000000001',room='00000000-0000-4000-8000-000000000002';
test('private drafts require authenticated identity and room ownership before invoking storage',async()=>{
 let called=0;const deps={privateDrafts:{get:async(actor)=>{called++;assert.equal(actor,owner);return {record:null};},save:async()=>{called++;return {};}},fetcher:async url=>Response.json(String(url).endsWith('/rpc/current_user_role')?'administrador':String(url).endsWith('/auth/v1/user')?{id:owner}:[{id:room,owner_id:'other'}])};
 const config={url:'http://127.0.0.1:54321',key:'sb_publishable_fixture'};
 assert.equal((await handleApi(new Request('http://local'),['drafts','catalog_product','fixture'],config,deps)).status,401);
 assert.equal((await handleApi(new Request('http://local',{headers:{Authorization:'Bearer fixture'}}),['drafts','image_plan',room],config,deps)).status,404);assert.equal(called,0);
 assert.equal((await handleApi(new Request('http://local',{headers:{Authorization:'Bearer fixture'}}),['drafts','catalog_product','fixture'],config,deps)).status,200);assert.equal(called,1);
});
test('private storage validates catalog and reference ownership; stale CAS is preserved',async()=>{
 const original=globalThis.fetch;let status='saved';let calls=0;
 globalThis.fetch=async(url,options)=>{calls++;const input=JSON.parse(options.body);assert.equal(input.p_owner_id,owner);return Response.json({status,record:{revision:2,payload:input.p_payload}});};
 try{const origin='https://dev.example.supabase.co';const service=privateDraftService(origin,'sb_secret_fixture',origin);const input={revision:1,name:'Piso',category:'Piso',material:'',finish:'',dimensions:'',prices:[]};const saved=await service.saveCatalog(owner,'90000000-0000-4000-8000-000000000001:2',input);assert.equal(saved.revision,2);status='revision_conflict';await assert.rejects(service.saveCatalog(owner,'90000000-0000-4000-8000-000000000001:2',input),e=>e.status===409);const before=calls;await assert.rejects(service.save(owner,'image_plan',room,{expected_revision:0,payload:{instructions:'test',references:[{name:'a',sha256:'0'.repeat(64),photo_key:'another-owner/file.jpg'}]}}),e=>e.status===400);assert.equal(calls,before);}finally{globalThis.fetch=original;}
});
test('discount and IVA are stored with their project under the quotation rules',async t=>{
 const project='70000000-0000-4000-8000-000000000001', calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{const input=JSON.parse(options.body);calls.push(input);return Response.json({status:'saved',record:{revision:1,payload:input.p_payload}});});
 const service=privateDraftService('http://127.0.0.1:54321','sb_secret_fixture');
 const terms={discount:{type:'percent',value:'10'},iva:{enabled:true,rate:'19'}};
 assert.equal((await service.save(owner,'quotation_terms',project,{expected_revision:0,payload:terms})).record.revision,1);
 assert.deepEqual([calls[0].p_kind,calls[0].p_draft_key,calls[0].p_payload],['quotation_terms',project,terms]);
 for(const payload of [null,{...terms,discount:{type:'percent',value:'101'}},{...terms,iva:{enabled:true,rate:'x'}},{...terms,note:'otra clave'}])
  await assert.rejects(service.save(owner,'quotation_terms',project,{expected_revision:1,payload}),/INVALID_PRIVATE_DRAFT/);
 await assert.rejects(service.save(owner,'quotation_terms','no-es-un-id',{expected_revision:0,payload:terms}),/INVALID_PRIVATE_DRAFT/);
 assert.equal(calls.length,1);
 const config={url:'http://127.0.0.1:54321',key:'sb_publishable_fixture'};
 const deps={privateDrafts:{get:async()=>assert.fail('sin permiso'),save:async()=>assert.fail('sin permiso')},fetcher:async url=>Response.json(String(url).endsWith('/rpc/current_user_role')?'asesor':String(url).endsWith('/auth/v1/user')?{id:owner}:[{id:project,owner_id:'other'}])};
 assert.equal((await handleApi(new Request('http://local',{headers:{Authorization:'Bearer fixture'}}),['drafts','quotation_terms',project],config,deps)).status,404);
});
