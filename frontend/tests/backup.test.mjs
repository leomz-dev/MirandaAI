import test from 'node:test';
import assert from 'node:assert/strict';
import {latestBackups,stampEdits,acknowledge,decodeBackup} from '../app/lib/backup.ts';
const fixture=()=>[{id:'p',name:'Project',client:'Client',city:'Bogotá',date:'2026-11-23',executionDate:'2028-01-01',updatedAt:'2026-11-23T00:00:00Z',revision:1,dirty:false,visits:[{id:'v',name:'Room',space:'',width:'',length:'',wallHeight:'',plumbing:'',floor:'',lighting:'',photoName:'',revision:1,dirty:false}]}];
test('latest backup merges projects and independently dated visits, not just active tab',()=>{
 const old=fixture(),newer=fixture();newer[0].visits[0]={...newer[0].visits[0],width:'4',dirty:true,localEditedAt:20};newer[0].localEditedAt=10;
 old[0]={...old[0],name:'New name',dirty:true,localEditedAt:30};old[0].visits[0].localEditedAt=1;
 const recovered=latestBackups([{savedAt:100,projects:old},{savedAt:50,projects:newer}]);assert.equal(recovered[0].name,'New name');assert.equal(recovered[0].visits[0].width,'4');assert.equal(recovered[0].visits[0].revision,1);
 assert.equal(latestBackups([{savedAt:100,projects:old},{savedAt:200,projects:[]}]).length,1);
});
test('newer server acknowledgement wins over identical stale pending backup',()=>{
 const old=fixture(),confirmed=fixture();old[0].dirty=true;old[0].localEditedAt=100;confirmed[0].revision=2;
 assert.equal(latestBackups([{savedAt:200,projects:old},{savedAt:150,projects:confirmed}])[0].revision,2);
});
test('different pending edit retains its original CAS revision against a newer clean backup',()=>{
 const local=fixture(),remote=fixture();local[0].name='Offline edit';local[0].dirty=true;remote[0].revision=8;
 const restored=latestBackups([{savedAt:100,projects:local},{savedAt:200,projects:remote}]);assert.equal(restored[0].name,'Offline edit');assert.equal(restored[0].revision,1);
});
test('network checkpoint preserves edits made in flight and carries confirmed revision forward',()=>{
 const sent=fixture();sent[0].dirty=true;sent[0].visits[0].dirty=true;
 const current=structuredClone(sent);current[0].name='Typed during save';current[0].visits[0].width='5';current[0].visits[0].dirty=true;
 const checkpoint=fixture();checkpoint[0].revision=2;checkpoint[0].visits[0].revision=3;
 const merged=acknowledge(current,sent,checkpoint);assert.equal(merged[0].name,'Typed during save');assert.equal(merged[0].revision,2);assert.equal(merged[0].dirty,true);assert.equal(merged[0].visits[0].width,'5');assert.equal(merged[0].visits[0].revision,3);assert.equal(merged[0].visits[0].dirty,true);
});
test('checkpoint retains newly added projects and clears only acknowledged creation tokens',()=>{
 const sent=fixture();sent[0].creation={id:'p'};const current=structuredClone(sent);current[0].name='New';current.push({...fixture()[0],id:'second'});const checkpoint=fixture();checkpoint[0].revision=2;
 const result=acknowledge(current,sent,checkpoint);assert.equal(result.length,2);assert.equal(result[0].creation,undefined);
});
test('backups accept legacy arrays and timestamp only entities whose content changed',()=>{
 const before=fixture();const next=structuredClone(before);next[0].visits[0].width='4';const stamped=stampEdits(before,next,100);assert.equal(stamped[0].localEditedAt,undefined);assert.equal(stamped[0].visits[0].localEditedAt,100);assert.equal(decodeBackup(JSON.stringify(before)).savedAt,0);assert.equal(decodeBackup(JSON.stringify({savedAt:50,projects:next})).savedAt,50);
});

test('confirmed newer local checkpoint suppresses older pending copy from another tab',()=>{
 const old=fixture(),latest=fixture();old[0].name='Old edit';old[0].dirty=true;old[0].localEditedAt=100;latest[0].name='Latest edit';latest[0].revision=3;latest[0].localEditedAt=200;
 assert.equal(latestBackups([{savedAt:300,projects:old},{savedAt:250,projects:latest}])[0].name,'Latest edit');
});
