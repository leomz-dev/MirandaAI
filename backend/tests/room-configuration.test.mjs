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
