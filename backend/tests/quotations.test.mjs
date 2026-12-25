import test from 'node:test';
import assert from 'node:assert/strict';
import {computeQuotation,validQuotationRequest,quotationService} from '../src/quotations.ts';
import {handleApi} from '../src/api.ts';
import {renderQuotationPdf} from '../src/pdf.ts';
import {PDFPage} from 'pdf-lib';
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
test('official PDF tells the client which chosen finishes are not in the total',async t=>{
 const text=[];
 t.mock.method(PDFPage.prototype,'drawText',value=>{text.push(value);});
 const base={project:meta,lines:[line],transport,discount:null,iva:null};
 const render=async extra=>{text.length=0;await renderQuotationPdf(computeQuotation({...base,...extra}),'COT-2030-00001','2030-01-01T00:00:00Z');return text.join(' ');};
 assert.match(await render({pending:[{room_id:project,room:'Baño',key:'ceiling',reason:'rate'},{room_id:project,room:'Baño',key:'wall',reason:'measures'},{room_id:owner,room:'Sala',key:'wall',reason:'measures'}],test_prices:true}),
  /PRECIOS DE PRUEBA.*TOTAL.*No incluye el estucado de paredes \(Baño, Sala\) ni el cielo raso \(Baño\): su valor está por confirmar\./);
 assert.doesNotMatch(await render({}),/No incluye|PRUEBA/);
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
// Base ficticia: cada tabla responde con las filas que cumplen los filtros de igualdad de la petición.
const batch='20000000-0000-4000-8000-000000000001', room1='82000000-0000-4000-8000-000000000001', room2='82000000-0000-4000-8000-000000000002', apartment='18000000-0000-4000-8000-000000000001';
const year={valid_from:'2027-01-01',valid_until:'2028-01-01'};
const staged=(row,sku,name,category,material='')=>({batch_id:batch,source_row:row,product_data:{ID_Producto:sku,Nombre_Comercial:name,Categoria:category,Material:material}});
const reference=(row,unit,amount_minor,extra={})=>({batch_id:batch,source_row:row,city:'TestCity',unit,amount_minor,...year,status:'published',is_test:true,...extra});
const pick=(row,unit,quantity,target,sku)=>({product_id:`${batch}:${row}`,unit,quantity,target,...(sku?{sku}:{})});
const database=(overrides={})=>({
 projects:[{...meta,project_type:'remodelacion',builder_unit_id:null}],
 project_visits:[{id:room1,name:'Ambiente 1',space:'Cocina',width:'2',length:'3',wall_height:'2.4'}],
 room_configuration_drafts:[],
 catalog_products:[{id:line.product_id,sku:line.sku,name:line.name,category:'test',material:''}],
 price_versions:[{id:'87000000-0000-4000-8000-000000000001',product_id:line.product_id,city:'TestCity',status:'published',valid_from:'2026-01-01',valid_until:'2028-01-01',unit:'m2',unit_amount_minor:100000,minor_unit_scale:0,currency:'COP'}],
 catalog_import_staging:[staged(7,'PIS-004','Gres claro ','Piso','Porcelanato'),staged(16,'PAR-001','Brick verde','Pared / Enchape','Ceramica'),staged(38,'PIPA-002','Fenicia','Piso y Pared','Ceramica'),
  staged(46,'LAV-001','Lavamanos','Sanitario / Lavamanos'),staged(58,'LAV-001','Lavaplatos','Grifería')],
 catalog_reference_prices:[reference(7,'m2',89000),reference(16,'m2',98000),reference(38,'m2',68000),reference(58,'unit',690000)],
 finish_prices:[{item:'muros',finish:'estucado_liso',amount_minor:32000,...year,is_test:true},{item:'cielo_raso',finish:'drywall_liso',amount_minor:92000,...year,is_test:true}],
 builder_project_units:[{id:apartment,area_m2:'58.00'}],
 obra_gris_area_prices:[['piso','porcelanato',4700000],['piso','ceramica',3240000],['muros','estucado_liso',4450000],['muros','enchape_ceramica',1910000],['pintura','general',2230000],['cielo_raso','estuco',1880000],['cielo_raso','drywall_perimetral',5640000]]
  .map(([item,finish,amount_minor])=>({item,finish,amount_minor,...year,is_test:true})),
 transport_rates:[{...transport,amount_minor:150000,is_test:false}],
 ...overrides,
});
const config1=(selection,finishes={},room_id=room1)=>({room_id,snapshot:{selection,finishes}});
async function quote(t,overrides){
 const tables=database(overrides), calls=[];
 t.mock.method(globalThis,'fetch',async input=>{
  const url=new URL(String(input)), name=url.pathname.split('/').at(-1);
  calls.push(url);
  assert.ok(tables[name],`tabla inesperada ${name}`);
  return Response.json(tables[name]);
 });
 const result=await quotationService('http://127.0.0.1:54321','sb_secret_test').preview(owner,{project_id:project,discount:null,iva:null});
 return {result,calls};
}
const fails=(t,overrides,code)=>assert.rejects(quote(t,overrides),e=>e.status===422 && e.code===code || assert.fail(`esperaba ${code}: ${e.stack}`));

test('quotation rejects a selected unit that differs from the price',async t=>{
 await fails(t,{room_configuration_drafts:[config1([{product_id:line.product_id,sku:line.sku,quantity:'2',unit:'ml',target:'piso'}])]},'PRICE_UNIT_MISMATCH');
 await fails(t,{room_configuration_drafts:[config1([pick(58,'ml','1','Lavaplatos')])]},'PRICE_UNIT_MISMATCH');
});

test('a review reference is priced by its imported row, never by a repeated code',async t=>{
 const {result,calls}=await quote(t,{room_configuration_drafts:[config1([pick(58,'unit','2','Grifería','LAV-001'),{...line,quantity:'2.5'}])]});
 assert.deepEqual(result.lines.map(l=>[l.product_id,l.sku,l.name,l.room,l.line_total_minor]),[
  [`${batch}:58`,'LAV-001','Lavaplatos','Cocina','1380000'],[line.product_id,line.sku,line.name,'Cocina','250000']]);
 assert.equal(result.totals.total_minor,'1780000');
 // La vigencia es la común a todas las tarifas y muestra el último día incluido.
 assert.deepEqual(result.validity,{from:'2027-01-01',until:'2027-12-31'});
 assert.equal(result.test_prices,true);
 const prices=calls.find(u=>u.pathname.endsWith('/catalog_reference_prices')).searchParams;
 assert.equal(prices.get('status'),'eq.published'); assert.equal(prices.get('city'),'eq.TestCity');
 assert.equal(prices.get('valid_from'),'lte.2027-06-01'); assert.equal(prices.get('valid_until'),'gt.2027-06-01');
 // La otra fila con el mismo código no tiene precio: no toma prestado el de su homónima.
 await fails(t,{room_configuration_drafts:[config1([pick(46,'unit','1','Baño','LAV-001')])]},'PRICE_NOT_FOUND');
 await fails(t,{room_configuration_drafts:[config1([pick(58,'unit','1','Grifería','LAV-999')])]},'PRODUCT_ID_MISMATCH');
 await fails(t,{room_configuration_drafts:[config1([pick(99,'unit','1','Grifería')])]},'PRODUCT_NOT_PUBLISHED');
 await fails(t,{room_configuration_drafts:[config1([{...line,product_id:'batch),(x:1'}])]},'PRODUCT_NOT_PUBLISHED');
});

test('approved prices alone carry no test notice',async t=>{
 const {result}=await quote(t,{room_configuration_drafts:[config1([line])]});
 assert.equal('test_prices' in result,false);
 assert.equal('pending' in result,false);
 assert.deepEqual(result.validity,{from:'2026-01-01',until:'2027-12-31'});
 // Un transporte inventado también deja la cotización sin validez comercial.
 const invented=await quote(t,{room_configuration_drafts:[config1([line])],transport_rates:[{...transport,amount_minor:150000,is_test:true}]});
 assert.equal(invented.result.test_prices,true);
});

test('the zone written by the advisor decides between floor and wall',async t=>{
 const visit={wall:'estucado_liso'};
 const stucco=async(row,target)=>(await quote(t,{room_configuration_drafts:[config1([pick(row,'m2','6',target)],visit)]})).result.lines.find(l=>l.kind)?.quantity;
 for(const target of ['Piso','piso ducha','Suelo']) assert.equal(await stucco(38,target),'24',target);
 for(const target of ['Paredes','Pared del fondo','Muro cocina']) assert.equal(await stucco(38,target),'18',target);
 // Un piso usado en una pared también le quita superficie al estuco.
 assert.equal(await stucco(7,'Pared del fondo'),'18');
});

test('remodelling adds stucco without the tiled area and the ceiling by its floor area',async t=>{
 const visits=[{id:room1,name:'Ambiente 1',space:'Cocina',width:'2',length:'3',wall_height:'2.4'},{id:room2,name:'Ambiente 2',space:'Cocina',width:'',length:'3',wall_height:'2.4'}];
 const finishes={wall:'estucado_liso',ceiling:'drywall_liso'};
 const {result}=await quote(t,{project_visits:visits,room_configuration_drafts:[
  config1([pick(7,'m2','6','Piso'),pick(16,'m2','10','Pared del fondo')],finishes),config1([pick(7,'m2','1','Piso')],finishes,room2)]});
 // 2 × (2 + 3) × 2,4 = 24 m² de muros, menos 10 m² de enchape.
 assert.deepEqual(result.lines.filter(l=>l.kind).map(l=>[l.kind,l.name,l.target,l.quantity,l.unit,l.line_total_minor,l.room]),[
  ['finish','Muros con estucado liso','Paredes','14','m2','448000','Cocina 1'],
  ['finish','Cielo raso en drywall liso','Cielo raso','6','m2','552000','Cocina 1']]);
 assert.deepEqual(result.pending,[{room_id:room2,room:'Cocina 2',key:'wall',reason:'measures'},{room_id:room2,room:'Cocina 2',key:'ceiling',reason:'measures'}]);
 assert.equal(result.totals.subtotal_minor,String(6*89000+10*98000+448000+552000+89000));
});

test('remodelling: tile over all walls leaves nothing to stucco and missing data is explained',async t=>{
 const wall={wall:'estucado_liso'};
 const covered=await quote(t,{room_configuration_drafts:[config1([pick(16,'m2','24','Paredes')],wall)]});
 assert.equal(covered.result.lines.length,1);
 assert.equal('pending' in covered.result,false);
 const only=await quote(t,{room_configuration_drafts:[config1([],wall)]});
 assert.equal(only.result.lines[0].quantity,'24');
 const unmeasured=[{id:room1,name:'Sala',space:'Sala',width:'',length:'',wall_height:''}];
 await fails(t,{project_visits:unmeasured,room_configuration_drafts:[config1([],wall)]},'MEASURES_REQUIRED');
 await fails(t,{finish_prices:[],room_configuration_drafts:[config1([],wall)]},'PRICE_NOT_FOUND');
 await fails(t,{room_configuration_drafts:[config1([],{ceiling:'sin_intervencion'})]},'NO_SELECTION');
 await fails(t,{},'NO_SELECTION');
});

const grey={projects:[{...meta,project_type:'obra_gris',builder_unit_id:apartment}],project_visits:[
 {id:room1,name:'Cocina',space:'Cocina',width:'',length:'',wall_height:''},{id:room2,name:'Baño principal',space:'Baño',width:'',length:'',wall_height:''}]};
test('obra gris charges one closed price per work for the whole apartment plus the other products',async t=>{
 const {result,calls}=await quote(t,{...grey,room_configuration_drafts:[
  config1([pick(7,'unit','1','Piso'),pick(58,'unit','3','Grifería')],{wall:'estucado_liso',ceiling:'estuco'}),
  config1([pick(38,'unit','1','Piso'),pick(16,'unit','1','Pared')],{wall:'estucado_liso',ceiling:'drywall_perimetral'},room2)]});
 // Con acabados distintos por ambiente manda el de mayor precio, y nada se cobra dos veces.
 assert.deepEqual(result.lines.map(l=>[l.kind,l.name,l.room,l.line_total_minor]),[
  ['area','Piso en porcelanato',undefined,'4700000'],['area','Muros con estucado liso',undefined,'4450000'],['area','Enchape en cerámica',undefined,'1910000'],
  ['area','Pintura de muros',undefined,'2230000'],['area','Cielo raso en drywall perimetral',undefined,'5640000'],[undefined,'Lavaplatos','Cocina','2070000']]);
 assert.equal(result.lines[0].detail,'58 m² · Gres claro, Fenicia');
 assert.equal(result.totals.subtotal_minor,'21000000');
 assert.equal(calls.find(u=>u.pathname.endsWith('/obra_gris_area_prices')).searchParams.get('area_m2'),'eq.58');
 assert.equal(calls.some(u=>u.pathname.endsWith('/finish_prices')),false);
});
test('obra gris waits for the closed price of its area instead of guessing one',async t=>{
 const room=[config1([pick(7,'unit','1','Piso')])];
 await fails(t,{...grey,obra_gris_area_prices:[],room_configuration_drafts:room},'AREA_PRICE_PENDING');
 await fails(t,{...grey,builder_project_units:[],room_configuration_drafts:room},'AREA_PRICE_PENDING');
 await fails(t,{...grey,projects:[{...grey.projects[0],execution_date:null}],room_configuration_drafts:room},'EXECUTION_DATE_REQUIRED');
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
