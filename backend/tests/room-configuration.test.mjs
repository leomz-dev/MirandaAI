import test from 'node:test';
import assert from 'node:assert/strict';
import {validRoomConfiguration,roomService} from '../src/room-configuration.ts';
import {handleApi} from '../src/api.ts';
const owner='00000000-0000-4000-8000-000000000001',room='82000000-0000-4000-8000-000000000001';
const selection={product_id:`${owner}:2`,quantity:'2.5',unit:'m2',target:'piso'};
const draft={expected_revision:0,source_revision:1,expected_project_revision:1,selection:[selection],photo_key:null};
test('room selections validate quantity, unit, targets and revision',()=>{
 assert.equal(validRoomConfiguration(draft),true);
 for(const patch of [{quantity:'0'},{quantity:'-1'},{quantity:'NaN'},{quantity:'2.5',unit:'unit'},{target:''},{product_id:'../../escape'}])assert.equal(validRoomConfiguration({...draft,selection:[{...selection,...patch}]}),false);
 assert.equal(validRoomConfiguration({...draft,selection:[selection,selection]}),false);
 assert.equal(validRoomConfiguration({...draft,expected_revision:-1}),false);
 assert.throws(()=>roomService('https://other.supabase.co','sb_secret_test'));
});
test('room storage is never invoked before Auth and ownership checks',async()=>{
 let calls=0;const rooms={get:async()=>{calls++;return {};},save:async()=>{calls++;return {};},upload:async()=>{calls++;return {};}};
 const config={url:'http://127.0.0.1:54321',key:'sb_publishable_test'};
 const req=new Request(`http://localhost/rooms/${room}/configuration`);
 assert.equal((await handleApi(req,['rooms',room,'configuration'],config,{rooms})).status,401);
 const auth=new Request(req,{headers:{Authorization:'Bearer test'}});
 const fetcher=async url=>Response.json(String(url).endsWith('/rpc/current_user_role') ? 'asesor' : String(url).includes('/auth/')?{id:owner}:[]);
 assert.equal((await handleApi(auth,['rooms',room,'configuration'],config,{rooms,fetcher})).status,404);
 assert.equal(calls,0);
});
test('saving keeps the wall finish that an outdated tab does not know',async t=>{
 const finishes={ceiling:'estuco',tile_height:null,floor_type:null,confirmed:true};
 let saved;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const path=String(url);
  if(path.includes('/project_visits?'))return Response.json([{project_id:owner}]);
  if(path.includes('/projects?'))return Response.json([{revision:1,city:'Barranquilla',execution_date:null}]);
  if(path.includes('/room_configuration_drafts?')){
   assert.match(path,new RegExp(`room_id=eq\\.${room}&owner_id=eq\\.${owner}`));
   return Response.json([{snapshot:{finishes:{...finishes,wall:'estucado_liso'}}}]);
  }
  saved=JSON.parse(init.body).p_snapshot.finishes;
  return Response.json({status:'saved'});
 });
 const service=roomService('http://127.0.0.1:54321','sb_secret_test');
 const save=async value=>{await service.save(owner,room,{...draft,selection:[],finishes:value});return saved;};
 assert.equal((await save(finishes)).wall,'estucado_liso');
 assert.equal((await save({...finishes,wall:'estucado_liso'})).wall,'estucado_liso');
 // Quitarlo a propósito llega como null y se guarda igual que antes de existir la opción.
 assert.deepEqual(await save({...finishes,wall:null}),finishes);
});
