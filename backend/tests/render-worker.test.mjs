import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { renderWorker } from '../src/render-worker.ts';

test('separate worker claims, verifies private input, stores output and finishes lease', async () => {
  const owner='00000000-0000-4000-8000-000000000001';
  const room='91000000-0000-4000-8000-000000000001';
  const project='90000000-0000-4000-8000-000000000001';
  const product='84000000-0000-4000-8000-000000000001';
  const jobId='95000000-0000-4000-8000-000000000001';
  const assetId='92000000-0000-4000-8000-000000000001';
  const input=await sharp({create:{width:64,height:64,channels:3,background:'#aaaaaa'}}).jpeg().toBuffer();
  const output=await sharp({create:{width:64,height:64,channels:3,background:'#bbbbbb'}}).png().toBuffer();
  const digest=createHash('sha256').update(input).digest('hex');
  const snapshot={room_id:room,source_revision:1,input_assets:[{asset_id:assetId,role:'room_photo',sha256:digest}],selection:[{product_id:product,target_region:'floor'}],instructions:'Piso claro'};
  const original=globalThis.fetch;
  let registered, finished=false, providerCalled=false;
  globalThis.fetch=async(url,init)=>{
    const u=String(url);
    if(u.endsWith('/rpc/claim_render_job')) return Response.json({job_id:jobId,owner_id:owner,lease_token:'96000000-0000-4000-8000-000000000001',snapshot});
    if(u.endsWith('/rpc/finish_render_job')) { finished=true; assert.equal(JSON.parse(init.body).p_result_asset_id,registered.id); return Response.json({status:'succeeded'}); }
    if(u.includes('/image_assets?storage_key=')) return Response.json(registered?[registered]:[]);
    if(u.includes('/image_assets?select=')) return Response.json([{id:assetId,owner_id:owner,project_id:project,role:'room_photo',storage_key:'room/test.jpg',sha256:digest,mime_type:'image/jpeg',status:'verified'}]);
    if(u.includes('/storage/v1/object/authenticated/room-draft-photos/')) return new Response(input,{status:200});
    if(u.includes('/catalog_products?')) return Response.json([{id:product,sku:'PIS-001',name:'Piso claro',category:'Piso',material:'Cerámica',finish:'Mate',dimensions:'60x60'}]);
    if(u.includes('/storage/v1/object/render-output/')) return Response.json({});
    if(u.includes('/project_visits?')) return Response.json([{project_id:project}]);
    if(u.endsWith('/rest/v1/image_assets?on_conflict=storage_key')) { registered=JSON.parse(init.body); return Response.json({}, {status:201}); }
    throw new Error(`unexpected ${u}`);
  };
  try {
    const worker=renderWorker('http://127.0.0.1:54321','sb_secret_fixture',async({images,prompt})=>{
      providerCalled=true;
      assert.equal(images[0].role,'room_photo');
      assert.match(prompt,/Piso claro/);
      return output;
    });
    assert.equal(await worker.runOnce(),true);
    assert.equal(providerCalled,true);
    assert.equal(finished,true);
    assert.equal(registered.role,'render_output');
  } finally { globalThis.fetch=original; }
});
