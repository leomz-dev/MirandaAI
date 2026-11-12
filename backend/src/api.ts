import { resolvePrice, uuid, validateRender, renderFingerprint, type PriceVersion, type RenderQueue } from './domain.ts';
export type ApiConfig = { url?: string; key?: string; catalogEnabled?: boolean };
export type ApiDependencies = { privateDrafts?:{get:(owner:string,kind:string,key:string)=>Promise<unknown>;save:(owner:string,kind:string,key:string,input:unknown)=>Promise<unknown>}; fetcher?: typeof fetch; queue?: RenderQueue; catalogPreview?: (query:string,offset:number,owner:string,filters?:Record<string,string>)=>Promise<unknown>;catalogSave?:(id:string,input:unknown,owner:string)=>Promise<unknown>; rooms?:{get:(owner:string,room:string)=>Promise<unknown>;save:(owner:string,room:string,input:unknown)=>Promise<unknown>;upload:(owner:string,room:string,input:unknown)=>Promise<unknown>} };
class ApiError extends Error { status: number; code: string; constructor(status:number, code:string) { super(code); this.status=status; this.code=code; } }
const response = (data: unknown, status = 200, requestId = crypto.randomUUID()) => Response.json(data, { status, headers: { 'Cache-Control':'private, no-store', 'X-Request-Id': requestId, 'X-Content-Type-Options':'nosniff', ...(status === 503 || status === 429 ? { 'Retry-After':'30' } : {}) } });
async function readBody(request: Request) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new ApiError(415,'JSON_REQUIRED');
  const reader = request.body?.getReader(); if (!reader) throw new ApiError(400,'INVALID_JSON');
  const decoder = new TextDecoder(); let text = ''; let size = 0;
  while (true) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 32768) { await reader.cancel(); throw new ApiError(413,'PAYLOAD_TOO_LARGE'); } text += decoder.decode(chunk.value, { stream:true }); }
  try { return JSON.parse(text + decoder.decode()); } catch { throw new ApiError(400,'INVALID_JSON'); }
}
export async function handleApi(request: Request, path: string[], config: ApiConfig, deps: ApiDependencies = {}): Promise<Response> {
  const requestId = crypto.randomUUID();
  try {
    const name = path.join('/'); const search = new URL(request.url).searchParams;
    if (request.method === 'GET' && name === 'capabilities') return response({ drafts:true, pricing_basis:'execution_date', target_concurrent_users:15, catalog:!!config.catalogEnabled, image_uploads:false,room_photos:!!deps.rooms,room_configuration:!!deps.rooms,catalog_review:!!deps.catalogPreview,private_drafts:!!deps.privateDrafts, visual_search:false, render_jobs:!!deps.queue, quotations:false },200,requestId);
    if (!['GET','POST'].includes(request.method)) throw new ApiError(405,'METHOD_NOT_ALLOWED');
    const token = request.headers.get('authorization');
    if (!token?.startsWith('Bearer ') || token.length > 12000) throw new ApiError(401,'UNAUTHENTICATED');
    if (!config.url || !config.key?.startsWith('sb_publishable_')) throw new ApiError(503,'DEVELOPMENT_NOT_CONFIGURED');
    const origin = new URL(config.url);
    if (!(origin.origin === 'https://development.example.test' || (['localhost','127.0.0.1'].includes(origin.hostname) && origin.protocol === 'http:'))) throw new ApiError(503,'INVALID_DEVELOPMENT_TARGET');
    const fetcher = deps.fetcher ?? fetch;
    async function upstream(path: string) {
      const result = await fetcher(`${origin.origin}${path}`, { headers: { apikey:config.key!, Authorization:token! }, signal:AbortSignal.timeout(8000), cache:'no-store' });
      if (!result.ok) throw new ApiError(result.status === 401 ? 401 : result.status === 403 ? 403 : 503, result.status === 401 ? 'UNAUTHENTICATED' : 'BACKEND_UNAVAILABLE');
      return result.json();
    }
    const user = await upstream('/auth/v1/user');
    if (!uuid(user.id)) throw new ApiError(401,'UNAUTHENTICATED');
    if(request.method==='POST'&&name==='catalog/product-drafts'){
      if(!deps.catalogSave)throw new ApiError(503,'CATALOG_EDITOR_NOT_CONFIGURED');
      const input=await readBody(request);
      if(!input||typeof input.id!=='string')throw new ApiError(400,'INVALID_CATALOG_EDIT');
      try{return response(await deps.catalogSave(input.id,input.draft,user.id),200,requestId);}catch(e){
        const error=e as {status?:number;code?:string};
        if(error.status===400||error.status===409)throw new ApiError(error.status,error.code??'INVALID_CATALOG_EDIT');throw e;
      }
    }
    const ownedRow = async (table: string, id: string) => {
      if (!uuid(id)) throw new ApiError(400,'INVALID_ID');
      const rows = await upstream(`/rest/v1/${table}?id=eq.${id}&select=*&limit=1`);
      if (!rows[0] || rows[0].owner_id !== user.id) throw new ApiError(404,'NOT_FOUND');
      return rows[0];
    };
    if(path.length===3&&path[0]==='drafts'){
      if(!deps.privateDrafts)throw new ApiError(503,'PRIVATE_DRAFTS_NOT_CONFIGURED');
      if(!['catalog_product','image_plan'].includes(path[1])||path[2].length>100)throw new ApiError(400,'INVALID_PRIVATE_DRAFT');
      if(path[1]==='image_plan')await ownedRow('project_visits',path[2]);
      try{return response(request.method==='GET'?await deps.privateDrafts.get(user.id,path[1],path[2]):await deps.privateDrafts.save(user.id,path[1],path[2],await readBody(request)),200,requestId);}
      catch(e){const error=e as {status?:number;code?:string};if(error.status&&[400,404,409,503].includes(error.status))throw new ApiError(error.status,error.code??'INVALID_PRIVATE_DRAFT');throw e;}
    }
    if(path.length===3&&path[0]==='rooms'&&['configuration','photo-upload'].includes(path[2])){
      await ownedRow('project_visits',path[1]);
      if(!deps.rooms)throw new ApiError(503,'ROOM_STORAGE_NOT_CONFIGURED');
      try{
        if(path[2]==='configuration')return response(request.method==='GET'?await deps.rooms.get(user.id,path[1]):await deps.rooms.save(user.id,path[1],await readBody(request)),200,requestId);
        if(request.method!=='POST')throw new ApiError(405,'METHOD_NOT_ALLOWED');
        return response(await deps.rooms.upload(user.id,path[1],await readBody(request)),200,requestId);
      }catch(e){const error=e as {status?:number;code?:string};if(error.status&&[400,404,405,409,503].includes(error.status))throw new ApiError(error.status,error.code??'ROOM_STORAGE_NOT_CONFIGURED');throw e;}
    }
    if (request.method === 'GET' && name === 'catalog/products') {
      const q = search.get('q')?.trim() ?? ''; const offset = Number(search.get('offset') ?? 0);
      if (q.length > 120 || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw new ApiError(400,'INVALID_SEARCH');
      if(deps.catalogPreview){const filters=Object.fromEntries(['category','material','finish','review','sort'].map(key=>[key,search.get(key)??'']));if(Object.values(filters).some(v=>v.length>120))throw new ApiError(400,'INVALID_SEARCH');return response(await deps.catalogPreview(q,offset,user.id,filters),200,requestId);}
      if (!config.catalogEnabled) throw new ApiError(503,'CATALOG_NOT_APPROVED');
      const params = new URLSearchParams({ select:'id,sku,name,category,description', status:'eq.published', order:'id.asc', limit:'25', offset:String(offset) });
      if (q) params.set('search_document', `wfts(spanish).${q}`);
      const items = await upstream(`/rest/v1/catalog_products?${params}`);
      return response({ items, next_offset:items.length === 25 ? offset + 25 : null },200,requestId);
    }
    if (request.method === 'GET' && name === 'prices/resolve') {
      const project = await ownedRow('projects', search.get('project_id') ?? ''); const productId = search.get('product_id') ?? '';
      if (!uuid(productId)) throw new ApiError(400,'INVALID_PRODUCT');
      if (!project.execution_date) throw new ApiError(422,'EXECUTION_DATE_REQUIRED');
      if (!config.catalogEnabled) throw new ApiError(503,'PRICES_NOT_APPROVED');
      const params = new URLSearchParams({ select:'*', product_id:`eq.${productId}`, city:`eq.${project.city}`, status:'eq.published', valid_from:`lte.${project.execution_date}`, or:`(valid_until.is.null,valid_until.gt.${project.execution_date})`, limit:'2' });
      const rows: PriceVersion[] = await upstream(`/rest/v1/price_versions?${params}`);
      const result = resolvePrice(rows,productId,project.city,project.execution_date);
      return response(result,result.status === 'available' ? 200 : result.status === 'ambiguous_price' ? 409 : 422,requestId);
    }
    if (request.method === 'POST' && path.length === 3 && path[0] === 'rooms' && path[2] === 'render-jobs') {
      const input = await readBody(request);
      if (!validateRender(input) || input.room_id !== path[1]) throw new ApiError(400,'INVALID_RENDER_REQUEST');
      const idempotencyKey = request.headers.get('idempotency-key');
      if (!uuid(idempotencyKey)) throw new ApiError(400,'IDEMPOTENCY_KEY_REQUIRED');
      const visit = await ownedRow('project_visits',path[1]);
      if (visit.revision !== input.source_revision) throw new ApiError(409,'REVISION_CONFLICT');
      if (!deps.queue) throw new ApiError(503,'RENDER_NOT_CONFIGURED');
      const job = await deps.queue.enqueue(input,{ ownerId:user.id,idempotencyKey,fingerprint:await renderFingerprint(input) });
      return response({ ...job, source_revision:input.source_revision, status_url:`/api/v1/render-jobs/${job.job_id}` },202,requestId);
    }
    if (request.method === 'POST' && name === 'assets/upload-intents') {
      const input = await readBody(request);
      if (!input || typeof input !== 'object' || !uuid(input.room_id) || !['image/jpeg','image/png'].includes(input.mime_type) || !Number.isInteger(input.size_bytes) || input.size_bytes < 1 || input.size_bytes > 12*1024*1024 || !/^[0-9a-f]{64}$/i.test(input.sha256)) throw new ApiError(400,'INVALID_ASSET');
      await ownedRow('project_visits',input.room_id);
      throw new ApiError(503,'PRIVATE_STORAGE_NOT_CONFIGURED');
    }
    if (request.method === 'POST' && name === 'references/search') {
      const input = await readBody(request);
      if (!input || typeof input !== 'object' || typeof input.query !== 'string' || !input.query.trim() || input.query.length > 500 || !uuid(input.project_id)) throw new ApiError(400,'INVALID_SEARCH');
      await ownedRow('projects',input.project_id);
      throw new ApiError(503,'RAG_INDEX_NOT_APPROVED');
    }
    if (request.method === 'GET' && path[0] === 'render-jobs' && path.length === 2) {
      if (!uuid(path[1])) throw new ApiError(400,'INVALID_ID');
      if (!deps.queue) throw new ApiError(503,'RENDER_NOT_CONFIGURED');
      const job = await deps.queue.get(path[1],user.id);
      if (!job) throw new ApiError(404,'NOT_FOUND');
      return response(job,200,requestId);
    }
    throw new ApiError(404,'ENDPOINT_NOT_FOUND');
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 503;
    return response({ error: { code:e instanceof ApiError ? e.code : 'BACKEND_UNAVAILABLE', request_id:requestId, retryable:status === 503 || status === 429 } },status,requestId);
  }
}
