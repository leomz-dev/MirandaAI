import test from 'node:test';
import assert from 'node:assert/strict';
import {renderMatches,validRoomConfiguration,roomService} from '../src/room-configuration.ts';
import {roomChoices,roomProgress} from '../src/room-progress.ts';
import {handleApi} from '../src/api.ts';
const owner='00000000-0000-4000-8000-000000000001',room='82000000-0000-4000-8000-000000000001';
const selection={product_id:`${owner}:2`,quantity:'2.5',unit:'m2',target:'piso'};
const draft={expected_revision:0,source_revision:1,expected_project_revision:1,selection:[selection],photo_key:null};
test('room selections validate quantity, unit, targets and revision',()=>{
 assert.equal(validRoomConfiguration(draft),true);
 for(const patch of [{quantity:'0'},{quantity:'-1'},{quantity:'NaN'},{quantity:'2.5',unit:'unit'},{target:''},{product_id:'../../escape'}])assert.equal(validRoomConfiguration({...draft,selection:[{...selection,...patch}]}),false);
 assert.equal(validRoomConfiguration({...draft,selection:[selection,selection]}),false);
 // El mismo producto vale en el piso y en la pared; repetido en la misma zona, no.
 assert.equal(validRoomConfiguration({...draft,selection:[selection,{...selection,target:'Pared'}]}),true);
 assert.equal(validRoomConfiguration({...draft,selection:[selection,{...selection,target:' PISO '}]}),false);
 assert.equal(validRoomConfiguration({...draft,render_id:null}),true);
 assert.equal(validRoomConfiguration({...draft,render_id:'../otro'}),false);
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
test('the render chosen for the client is checked, kept by old tabs and dropped when the finishes change',async t=>{
 const render='89000000-0000-4000-8000-000000000001',other='89000000-0000-4000-8000-000000000002';
 const chosen={name:'Gres',target:'Piso'};
 let stored={selection:[{...selection,...chosen}],finishes:{wall:'estucado_liso'},render_id:render}, saved, source={};
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const path=String(url);
  if(path.includes('/project_visits?'))return Response.json([{project_id:owner}]);
  if(path.includes('/projects?'))return Response.json([{revision:1,city:'Barranquilla',execution_date:null}]);
  if(path.includes('/room_configuration_drafts?'))return Response.json([{snapshot:stored}]);
  if(path.includes('/catalog_import_staging?'))return Response.json([]);
  if(path.includes('/room_renders?')){
   assert.match(path,new RegExp(`room_id=eq\\.${room}&owner_id=eq\\.${owner}&status=eq\\.succeeded`));
   return Response.json(path.includes(render)?[{id:render,storage_key:`${owner}/${room}/${render}.jpg`,request:{products:[chosen],finishes:{wall:'estucado_liso'},...source}}]:[]);
  }
  if(path.includes('/object/sign/room-renders/'))return Response.json({signedURL:'/signed.jpg'});
  saved=JSON.parse(init.body).p_snapshot;
  return Response.json({status:'saved'});
 });
 const service=roomService('http://127.0.0.1:54321','sb_secret_test');
 const save=async extra=>{await service.save(owner,room,{...draft,selection:[],...extra});return saved.render_id;};
 assert.equal(await save({}),render);
 assert.equal(await save({render_id:render}),render);
 assert.equal(await save({render_id:null}),undefined);
 await assert.rejects(save({render_id:other}),/INVALID_ROOM_CONFIGURATION/);
 assert.match((await service.get(owner,room)).render_url,/signed\.jpg$/);
 // El cliente ve que la imagen salió del plano y no de una foto.
 assert.equal((await service.get(owner,room)).render_from_plan,undefined);
 source={view_key:'plano.jpg'};
 assert.equal((await service.get(owner,room)).render_from_plan,true);
 stored={...stored,finishes:{}};
 const outdated=await service.get(owner,room);
 assert.equal(outdated.render_url,undefined);
 assert.equal(outdated.render_outdated,true);
 assert.equal(renderMatches({products:[chosen]},{selection:[{...selection,name:'Gres ',target:'piso'}],finishes:{ceiling:'sin_intervencion'}}),true);
});
test('a render stops matching when only the finish of a model changes',()=>{
 const white={...selection,name:'Mueble alto',target:'Muebles'}, oak={...white,product_id:'84000000-0000-4000-8000-000000000099'};
 assert.equal(renderMatches({products:[white]},{selection:[white]}),true);
 assert.equal(renderMatches({products:[white]},{selection:[oak]}),false);
 // «Pared» y «Paredes» son la misma zona, también para no repetir un producto.
 assert.equal(renderMatches({products:[{...white,target:'Pared'}]},{selection:[{...white,target:'paredes '}]}),true);
 assert.equal(validRoomConfiguration({...draft,selection:[{...selection,target:'Pared'},{...selection,target:'Paredes'}]}),false);
 // Los primeros renders no guardaban la referencia: se comparan por nombre.
 assert.equal(renderMatches({products:[{name:'Mueble alto',target:'Muebles'}]},{selection:[oak]}),true);
});
test('a single criterion says how advanced each room is',async t=>{
 const measured={width:'3',length:'4',wallHeight:'2.4'}, none={width:'',length:'',wallHeight:''};
 const floor={target:'Piso ducha'}, wall={target:'Pared'};
 const label=(room,snapshot,byArea=false)=>roomProgress(room,snapshot&&roomChoices(snapshot),byArea).label;
 assert.equal(label(none,{}),'Sin empezar');
 assert.equal(label(measured,{}),'En proceso · Falta: acabados');
 assert.equal(label({...measured,wallHeight:''},{selection:[floor]}),'En proceso · Falta: altura');
 assert.equal(label(none,{selection:[floor]}),'En proceso · Falta: medidas');
 assert.equal(label(measured,{selection:[floor]}),'Listo');
 // Obra gris no se mide: espera las tres decisiones de base, y «Sin intervención» es una de ellas.
 assert.equal(label(none,{},true),'Sin empezar');
 assert.equal(label(none,{selection:[{target:'Mesón'}]},true),'En proceso · Falta: piso, muros, cielo raso');
 assert.equal(label(none,{selection:[floor],finishes:{wall:'estucado_liso',ceiling:'sin_intervencion'}},true),'Listo');
 assert.equal(label(none,{selection:[floor,wall],finishes:{ceiling:'estuco'}},true),'Listo');
 assert.deepEqual(roomChoices({selection:[floor],finishes:{wall:'estucado_liso',ceiling:'sin_intervencion'}}),{finishes:2,missing:[]});
 assert.equal(label(measured,undefined),'Con medidas');

 const urls=[];
 t.mock.method(globalThis,'fetch',async url=>{urls.push(String(url));return Response.json([{room_id:room,selection:[floor],finishes:null}]);});
 const service=roomService('http://127.0.0.1:54321','sb_secret_test');
 assert.deepEqual(await service.progress({owner}),{[room]:{finishes:1,missing:['muros','cielo raso']}});
 await service.progress({rooms:Array.from({length:150},()=>room)});
 assert.equal(urls.length,3);
 assert.match(urls[0],new RegExp('owner_id=eq\\.'+owner));
 assert.match(urls[1],/room_id=in\./);
});
