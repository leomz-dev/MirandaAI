import test from 'node:test';
import assert from 'node:assert/strict';
import {computeQuotation,validQuotationRequest,quotationService} from '../src/quotations.ts';
import {handleApi} from '../src/api.ts';
import {renderQuotationPdf} from '../src/pdf.ts';
const owner='00000000-0000-4000-8000-000000000001',project='83000000-0000-4000-8000-000000000001';
const line={product_id:'84000000-0000-4000-8000-000000000001',sku:'QTEST-1',name:'Fixture',target:'piso',quantity:'2.5',unit:'m2',unit_amount_minor:'100000',minor_unit_scale:0,currency:'COP'};
const transport={city:'TestCity',amount_minor:'150000',valid_from:'2026-01-01',valid_until:'2028-01-01'};
const meta={id:project,name:'Quotation test',client:'Fixture',city:'TestCity',execution_date:'2027-06-01'};
test('quotation request validation bounds discount, IVA and project',()=>{
 assert.equal(validQuotationRequest({project_id:project,discount:null,iva:null}),true);
 assert.equal(validQuotationRequest({project_id:project,discount:{type:'percent',value:'10'},iva:{enabled:true,rate:'19'}}),true);
 for(const bad of [
  {project_id:'nope',discount:null,iva:null},
  {project_id:project,discount:{type:'percent',value:'101'},iva:null},
  {project_id:project,discount:{type:'amount',value:'-5'},iva:null},
  {project_id:project,discount:{type:'other',value:'1'},iva:null},
  {project_id:project,discount:null,iva:{enabled:true,rate:'abc'}},
  {project_id:project,discount:null,iva:{enabled:true,rate:'120'}},
 ]) assert.equal(validQuotationRequest(bad),false);
});
test('quotation totals: discounts, optional IVA and transport',()=>{
 const base=computeQuotation({project:meta,lines:[line],transport,discount:null,iva:null});
 assert.equal(base.totals.subtotal_minor,'250000');
 assert.equal(base.totals.discount_minor,'0');
 assert.equal(base.totals.iva_minor,'0');
 assert.equal(base.totals.total_minor,'400000');
 const percent=computeQuotation({project:meta,lines:[line],transport,discount:{type:'percent',value:'10'},iva:{enabled:true,rate:'19'}});
 assert.equal(percent.totals.discount_minor,'25000');
 assert.equal(percent.totals.taxable_minor,'225000');
 assert.equal(percent.totals.iva_minor,'42750');
 assert.equal(percent.totals.total_minor,'417750');
 const amount=computeQuotation({project:meta,lines:[line],transport,discount:{type:'amount',value:'50000'},iva:{enabled:true,rate:'19'}});
 assert.equal(amount.totals.total_minor,'388000');
 const clamped=computeQuotation({project:meta,lines:[line],transport,discount:{type:'amount',value:'999999999'},iva:{enabled:true,rate:'19'}});
 assert.equal(clamped.totals.discount_minor,'250000');
 assert.equal(clamped.totals.taxable_minor,'0');
 assert.equal(clamped.totals.total_minor,'150000');
});
test('quotation totals: decimal quantities round half up and lines aggregate',()=>{
 const odd={...line,unit_amount_minor:'99999',quantity:'0.333'};
 const one=computeQuotation({project:meta,lines:[odd],transport,discount:null,iva:null});
 assert.equal(one.lines[0].line_total_minor,'33300');
 const two=computeQuotation({project:meta,lines:[line,{...line,quantity:'3',unit:'unit',unit_amount_minor:'80000'}],transport,discount:null,iva:null});
 assert.equal(two.totals.subtotal_minor,'490000');
 assert.equal(two.lines.length,2);
 assert.throws(()=>computeQuotation({project:meta,lines:[],transport,discount:null,iva:null}),/NO_SELECTION/);
});
test('quotation service stays closed off the approved target',()=>{
 assert.throws(()=>quotationService('https://other.supabase.co','sb_secret_test'),/QUOTATION_NOT_CONFIGURED/);
});
const config={url:'http://127.0.0.1:54321',key:'sb_publishable_local_test'};
const mock=async url=>Response.json(String(url).endsWith('/rpc/current_user_role') ? 'asesor' : String(url).includes('/auth/')?{id:owner}:[]);
const post=(path,body)=>new Request(`http://localhost/api/v1/${path}`,{method:'POST',headers:{Authorization:'Bearer fake-test-token','Content-Type':'application/json','Idempotency-Key':project},...(body?{body:JSON.stringify(body)}:{})});
test('quotation endpoints require Auth and a configured engine',async()=>{
 const noAuth=new Request('http://localhost/api/v1/quotations/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project_id:project})});
 assert.equal((await handleApi(noAuth,['quotations','preview'],config,{fetcher:mock})).status,401);
 const r=await handleApi(post('quotations/preview',{project_id:project}),['quotations','preview'],config,{fetcher:mock});
 assert.equal(r.status,503); assert.equal((await r.json()).error.code,'QUOTATION_NOT_CONFIGURED');
});
test('capabilities reflect the quotation engine',async()=>{
 const caps=await handleApi(new Request('http://localhost/api/v1/capabilities'),['capabilities'],config);
 assert.equal((await caps.json()).quotations,false);
 const withEngine=await handleApi(new Request('http://localhost/api/v1/capabilities'),['capabilities'],config,{quotations:{preview:async()=>({}),issue:async()=>({}),get:async()=>({}),list:async()=>([])}});
 assert.equal((await withEngine.json()).quotations,true);
});
test('official PDF renders issued snapshot and failed upload is recoverable on GET',async()=>{
 const snapshot=computeQuotation({project:meta,lines:[line],transport,discount:null,iva:null});
 const bytes=await renderQuotationPdf(snapshot,'COT-2030-00001','2030-01-01T00:00:00Z');
 assert.equal(new TextDecoder().decode(bytes.slice(0,8)).startsWith('%PDF-'),true);
 const original=globalThis.fetch;
 const quotationId='86000000-0000-4000-8000-000000000001';
 let failUpload=true, archived=false, uploads=0;
 globalThis.fetch=async(url,init)=>{
  const u=String(url);
  if(u.includes('/rest/v1/quotations?')) return Response.json([{id:quotationId,folio:'COT-2030-00001',snapshot,created_at:'2030-01-01T00:00:00Z'}]);
  if(u.includes('/rest/v1/quotation_documents?')) return Response.json([{status:archived?'archived':'pending'}]);
  if(u.includes('/storage/v1/object/quotation-pdfs/')) { uploads++; return new Response('',{status:failUpload?503:200}); }
  if(u.endsWith('/rest/v1/rpc/archive_quotation_pdf')) { archived=true; return Response.json({status:'archived'}); }
  if(u.includes('/storage/v1/object/sign/quotation-pdfs/')) return Response.json({signedURL:'/object/sign/quotation-pdfs/signed.pdf'});
  throw new Error(`unexpected ${u}`);
 };
 try {
  const service=quotationService('http://127.0.0.1:54321','sb_secret_test');
  const pending=await service.get(owner,quotationId);
  assert.equal(pending.pdf_status,'pending');
  assert.equal(pending.folio,'COT-2030-00001');
  failUpload=false;
  const recovered=await service.get(owner,quotationId);
  assert.equal(recovered.pdf_status,'archived');
  assert.match(recovered.pdf_url,/signed\.pdf$/);
  assert.equal(uploads,2);
 } finally { globalThis.fetch=original; }
});
test('quotation rejects a selected unit that differs from the published price',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async(url)=>{
  const u=String(url);
  if(u.includes('/rest/v1/projects?')) return Response.json([meta]);
  if(u.includes('/rest/v1/project_visits?')) return Response.json([{id:'82000000-0000-4000-8000-000000000001'}]);
  if(u.includes('/rest/v1/room_configuration_drafts?')) return Response.json([{snapshot:{selection:[{product_id:line.product_id,sku:line.sku,quantity:'2',unit:'ml',target:'piso'}]}}]);
  if(u.includes('/rest/v1/catalog_products?')) return Response.json([{id:line.product_id,sku:line.sku,name:line.name}]);
  if(u.includes('/rest/v1/price_versions?')) return Response.json([{id:'87000000-0000-4000-8000-000000000001',product_id:line.product_id,city:meta.city,status:'published',valid_from:'2026-01-01',valid_until:'2028-01-01',unit:'m2',unit_amount_minor:'100000',currency:'COP'}]);
  throw new Error(`unexpected ${u}`);
 };
 try {
  const service=quotationService('http://127.0.0.1:54321','sb_secret_test');
  await assert.rejects(service.preview(owner,{project_id:project,discount:null,iva:null}),/PRICE_UNIT_MISMATCH/);
 } finally { globalThis.fetch=original; }
});

test('a review SKU cannot borrow the price of another product with the same code',async t=>{
  let lookup=false;
  t.mock.method(globalThis,'fetch',async input=>{
    const url=String(input);
    if(url.includes('/projects?')) return Response.json([meta]);
    if(url.includes('/project_visits?')) return Response.json([{id:crypto.randomUUID()}]);
    if(url.includes('/room_configuration_drafts?')) return Response.json([{snapshot:{selection:[
      {...line,product_id:crypto.randomUUID()+':12',name:'Other product',approval:'pending_review'}
    ]}}]);
    lookup=true;
    return Response.json([]);
  });
  const service=quotationService('http://127.0.0.1:54321','sb_secret_fixture');
  await assert.rejects(service.preview(owner,{project_id:project,discount:null,iva:null}),
    e=>e.status===422 && e.code==='PRODUCT_NOT_PUBLISHED');
  assert.equal(lookup,false);
});

test('published options use the advisor session, published COP rates and inclusive presentation dates',async()=>{
  const config={url:'http://127.0.0.1:54321',key:'sb_publishable_fixture'};
  const req=new Request('http://local/catalog/products?source=published',{headers:{Authorization:'Bearer fixture'}});
  const result=await handleApi(req,['catalog','products'],config,{
    catalogPreview:()=>assert.fail('mixed review and published products'),
    fetcher:async(input,options)=>{
      const url=new URL(input);
      if(url.pathname==='/rest/v1/rpc/current_user_role')return Response.json('asesor');
      if(url.pathname==='/auth/v1/user')return Response.json({id:owner});
      assert.equal(options.headers.Authorization,'Bearer fixture');
      assert.equal(url.searchParams.get('status'),'eq.published');
      assert.equal(url.searchParams.get('prices.status'),'eq.published');
      assert.equal(url.searchParams.get('prices.currency'),'eq.COP');
      return Response.json([{id:line.product_id,prices:[{...line,minor_unit_scale:2,valid_until:'2028-01-01'}]}]);
    }
  });
  const data=await result.json();
  assert.equal(result.status,200);
  assert.equal(data.mode,'published');
  assert.equal(data.items[0].prices[0].amount_cop,'1000');
  assert.equal(data.items[0].prices[0].valid_until,'2027-12-31');
});
test('obra gris waits for the closed price per area instead of pricing by m2',async()=>{
 const original=globalThis.fetch;
 const calls=[];
 globalThis.fetch=async(url)=>{
  const u=String(url); calls.push(u);
  if(u.includes('/rest/v1/projects?')) return Response.json([{...meta,project_type:'obra_gris'}]);
  throw new Error(`unexpected ${u}`);
 };
 try {
  const service=quotationService('http://127.0.0.1:54321','sb_secret_test');
  await assert.rejects(service.preview(owner,{project_id:project,discount:null,iva:null}),/AREA_PRICE_PENDING/);
  assert.equal(calls.length,1);
  assert.match(calls[0],/project_type/);
 } finally { globalThis.fetch=original; }
});
