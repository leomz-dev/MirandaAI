import { workspaceAccess } from "./access.ts";
import { advisorOf, type Advisor } from "./advisor.ts";
import { categorySources, roomSources } from "./catalog-taxonomy.ts";
import { resolvePrice, uuid, validateRender, renderFingerprint, type PriceVersion, type RenderQueue } from './domain.ts';
import { isAllowedSupabaseOrigin, type CatalogMode } from './config.ts';

export type ApiConfig = {
  url?: string;
  key?: string;
  healthKey?: string;
  catalogEnabled?: boolean;
  catalogMode?: CatalogMode;
  allowedOrigin?: string;
};

export type CatalogSearchFn = (
  query: string,
  offset: number,
  filters?: Record<string, string>,
) => Promise<unknown>;

export type ApiDependencies = {
  privateDrafts?: {
    get: (owner: string, kind: string, key: string) => Promise<unknown>;
    save: (owner: string, kind: string, key: string, input: unknown) => Promise<unknown>;
  };
  fetcher?: typeof fetch;
  queue?: RenderQueue;
  rateLimit?: (owner: string, bucket: string, limit: number, windowSeconds: number) => Promise<{ allowed: boolean; retryAfter: number }>;
  catalogSearch?: CatalogSearchFn;
  catalogPreview?: (query: string, offset: number, owner: string | null, filters?: Record<string, string>) => Promise<unknown>;
  catalogSave?: (id: string, input: unknown, owner: string) => Promise<unknown>;
  rooms?: {
    get: (owner: string, room: string) => Promise<unknown>;
    save: (owner: string, room: string, input: unknown) => Promise<unknown>;
    upload: (owner: string, room: string, input: unknown) => Promise<unknown>;
    sync: (owner: string, input: unknown) => Promise<unknown>;
    progress: (filter: { owner: string }) => Promise<unknown>;
  };
  renders?: {
    list: (owner: string, room: string, isAdmin: boolean) => Promise<unknown>;
    start: (owner: string, room: string, input: unknown, idempotencyKey: string) => Promise<unknown>;
  };
  quotations?: {
    preview: (owner: string, input: unknown, advisor?: Advisor) => Promise<unknown>;
    issue: (owner: string, input: unknown, idempotencyKey: string, advisor?: Advisor) => Promise<unknown>;
    summary?: (owner: string) => Promise<unknown>;
    get: (owner: string, id: string) => Promise<unknown>;
    list: (owner: string, projectId: string, offset: number) => Promise<unknown>;
  };
  workspace?: {
    projects: (actor: string, offset: number) => Promise<unknown>;
    project: (actor: string, id: string) => Promise<unknown>;
    quotations: (actor: string, offset: number) => Promise<unknown>;
    quotation: (actor: string, id: string) => Promise<unknown>;
  };
  references?: {
    form: () => Promise<unknown>;
    get: (actor: string, id: unknown) => Promise<unknown>;
    save: (actor: string, input: unknown) => Promise<unknown>;
    setArchived: (actor: string, id: unknown, archived: unknown) => Promise<unknown>;
    upload: (actor: string, input: unknown) => Promise<unknown>;
  };
  builderUnits?: {
    list: (actor: string) => Promise<unknown>;
    save: (actor: string, input: unknown) => Promise<unknown>;
    setState: (actor: string, id: unknown, action: unknown) => Promise<unknown>;
    upload: (actor: string, input: unknown) => Promise<unknown>;
  };
  admin?: {
    inviteUser: (actor: string, input: {email: string; role: string; delivery: string; resend?: string}) => Promise<unknown>;
    listUsers: (actor: string) => Promise<unknown>;
    removeUser: (actor: string, target: string, email: string | null, role: string, pending: boolean) => Promise<unknown>;
    changeUserRole: (actor: string, target: string, role: string) => Promise<unknown>;
    listCatalogDrafts: (actor: string, offset: number) => Promise<unknown>;
    publishCatalogDraft: (actor: string, owner: string, productId: string, revision: number) => Promise<unknown>;
    referencePrices: (actor: string, id: string) => Promise<unknown>;
    publishReferencePrices: (actor: string, id: string, version: unknown, prices: unknown) => Promise<unknown>;
    baseFinishPrices: (actor: string, city: unknown, area: unknown) => Promise<unknown>;
    publishBaseFinishPrices: (actor: string, city: unknown, area: unknown, version: unknown, prices: unknown) => Promise<unknown>;
  };
};

class ApiError extends Error {
  status: number;
  code: string;
  retryAfter?: number;
  issues?: unknown[];
  constructor(status: number, code: string, retryAfter?: number, issues?: unknown[]) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.issues = issues;
  }
}

const response = (data: unknown, status = 200, requestId = crypto.randomUUID(), retryAfter?: number) =>
  Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Request-Id': requestId,
      'X-Content-Type-Options': 'nosniff',
      ...(status === 503 || status === 429 ? { 'Retry-After': String(retryAfter ?? 30) } : {}),
    },
  });

async function readBody(request: Request) {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new ApiError(415, 'JSON_REQUIRED');
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, 'INVALID_JSON');
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 32768) {
      await reader.cancel();
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE');
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new ApiError(400, 'INVALID_JSON');
  }
}

export async function handleApi(
  request: Request,
  path: string[],
  config: ApiConfig,
  deps: ApiDependencies = {},
): Promise<Response> {
  const requestId = crypto.randomUUID();
  const startedAt = Date.now();
  const reply = (data: unknown, status = 200, id = requestId, retryAfter?: number) => {
    console.info(JSON.stringify({ event: 'api_request', request_id: requestId,
      method: request.method, endpoint: path[0] ?? 'root', status,
      duration_ms: Date.now() - startedAt }));
    return response(data, status, id, retryAfter);
  };
  try {
    const name = path.join('/');
    const search = new URL(request.url).searchParams;
    if (request.method === 'GET' && name === 'health') {
      if (!config.url || !config.key?.startsWith('sb_publishable_') || !config.healthKey?.startsWith('sb_secret_') ||
          !isAllowedSupabaseOrigin(config.url, config.allowedOrigin)) {
        return reply({ status: 'degraded' }, 503);
      }
      const origin = new URL(config.url).origin;
      const fetcher = deps.fetcher ?? fetch;
      const checks = await Promise.allSettled([
        fetcher(`${origin}/auth/v1/health`, { headers: { apikey: config.key }, signal: AbortSignal.timeout(4000), cache: 'no-store' }),
        fetcher(`${origin}/rest/v1/catalog_products?select=id&limit=0`, { headers: { apikey: config.healthKey }, signal: AbortSignal.timeout(4000), cache: 'no-store' }),
      ]);
      const healthy = checks.every(c => c.status === 'fulfilled' && c.value.ok);
      return reply({ status: healthy ? 'healthy' : 'degraded' }, healthy ? 200 : 503);
    }
    const isCatalogPublished = Boolean(config.catalogEnabled || config.catalogMode === 'published' || deps.catalogSearch);
    const catalogMode: CatalogMode =
      config.catalogMode ??
      (isCatalogPublished ? 'published' : deps.catalogPreview ? 'staging_review' : 'disabled');

    if (request.method === 'GET' && name === 'capabilities') {
      return reply(
        {
          drafts: true,
          pricing_basis: 'execution_date',
          target_concurrent_users: 15,
          catalog: isCatalogPublished,
          catalog_mode: catalogMode,
          image_uploads: false,
          room_photos: !!deps.rooms,
          room_configuration: !!deps.rooms,
          catalog_review: !!deps.catalogPreview,
          private_drafts: !!deps.privateDrafts,
          visual_search: false,
          render_jobs: !!deps.queue,
          quotations: !!deps.quotations,
        },
        200,
        requestId,
      );
    }
    if (!['GET', 'POST'].includes(request.method)) throw new ApiError(405, 'METHOD_NOT_ALLOWED');
    const token = request.headers.get('authorization');
    if (!token?.startsWith('Bearer ') || token.length > 12000) throw new ApiError(401, 'UNAUTHENTICATED');
    if (!config.url || !config.key?.startsWith('sb_publishable_')) {
      throw new ApiError(503, 'DEVELOPMENT_NOT_CONFIGURED');
    }
    if (!isAllowedSupabaseOrigin(config.url, config.allowedOrigin)) {
      throw new ApiError(503, 'INVALID_DEVELOPMENT_TARGET');
    }
    const origin = new URL(config.url);
    const fetcher = deps.fetcher ?? fetch;
    async function upstream(upstreamPath: string) {
      const result = await fetcher(`${origin.origin}${upstreamPath}`, {
        headers: { apikey: config.key!, Authorization: token! },
        signal: AbortSignal.timeout(20000),
        cache: 'no-store',
      });
      if (!result.ok) {
        throw new ApiError(
          result.status === 401 ? 401 : result.status === 403 ? 403 : 503,
          result.status === 401 ? 'UNAUTHENTICATED' : 'BACKEND_UNAVAILABLE',
        );
      }
      return result.json();
    }

    const user = await upstream('/auth/v1/user');
    if (!uuid(user.id)) throw new ApiError(401, 'UNAUTHENTICATED');
    if (deps.rateLimit) {
      const bucket = name === 'quotations/issue' ? 'quotation_issue'
        : name.endsWith('/render-jobs') ? 'render_enqueue'
        : request.method === 'GET' ? 'read' : 'write';
      const limit = bucket === 'render_enqueue' ? 3 : bucket === 'quotation_issue' ? 10 : bucket === 'read' ? 60 : 20;
      const seconds = bucket === 'render_enqueue' || bucket === 'quotation_issue' ? 3600 : 60;
      const budget = await deps.rateLimit(user.id, bucket, limit, seconds);
      if (!budget.allowed) throw new ApiError(429, 'RATE_LIMITED', budget.retryAfter);
    }

    // Do not infer privileges from the client, user metadata, or a cached role.
    const permissions = workspaceAccess(await upstream('/rest/v1/rpc/current_user_role'));
    if (!permissions.role) throw new ApiError(403, 'ACCESS_REVOKED');
    if (path[0] === 'admin') {
      if (path[1] === 'workspace') {
        if (!permissions.canReadTeam) throw new ApiError(403, 'ADMIN_REQUIRED');
        if (request.method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED');
        if (!deps.workspace) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
        const resource = path[2];
        if ((resource !== 'projects' && resource !== 'quotations') || path.length > 4)
          throw new ApiError(404, 'ENDPOINT_NOT_FOUND');
        if (resource === 'quotations' && !deps.quotations)
          throw new ApiError(503, 'QUOTATION_NOT_CONFIGURED');
        const id = path[3];
        const offset = Number(search.get('offset') ?? '0');
        if ((path.length === 4 && !uuid(id)) || !Number.isSafeInteger(offset) || offset < 0)
          throw new ApiError(400, 'INVALID_WORKSPACE_QUERY');
        try {
          const service = deps.workspace;
          if (id) return reply(await (resource === 'projects'
            ? service.project(user.id, id) : service.quotation(user.id, id)));
          return reply(await service[resource](user.id, offset));
        } catch (exception) {
          const error = exception as { status?: number; code?: string };
          if (error.status && [400, 403, 404, 503].includes(error.status))
            throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
          throw new ApiError(503, 'ADMIN_BACKEND_UNAVAILABLE');
        }
      }
      if (!permissions.canManageSettings) throw new ApiError(403, 'ADMIN_REQUIRED');
    }
    if ((name === 'catalog/product-drafts' || (path[0] === 'drafts' && path[1] === 'catalog_product'))
        && !permissions.canEditCatalog) {
      throw new ApiError(403, 'ADMIN_REQUIRED');
    }

    if (request.method === 'POST' && name === 'admin/users/invite') {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      const input = await readBody(request);
      if (!input || typeof input !== 'object') throw new ApiError(400, 'INVALID_INVITATION');
      try {
        return reply(await deps.admin.inviteUser(user.id, input), 201);
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 403, 409, 429, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'INVITE_FAILED');
        }
        throw new ApiError(503, 'INVITE_FAILED');
      }
    }

    if (request.method === 'GET' && name === 'admin/users') {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      try {
        return reply(await deps.admin.listUsers(user.id));
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 403, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        }
        throw e;
      }
    }

    if (request.method === 'POST' && name === 'admin/users/remove') {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      const input = await readBody(request);
      if (!input || !uuid(input.user_id) || typeof input.pending !== 'boolean' ||
          (input.email !== null && typeof input.email !== 'string') ||
          !['administrador', 'asesor'].includes(input.role)) throw new ApiError(400, 'INVALID_USER');
      if (user.id.toLowerCase() === input.user_id.toLowerCase()) throw new ApiError(409, 'SELF_REMOVAL');
      try {
        return reply(await deps.admin.removeUser(user.id, input.user_id, input.email, input.role, input.pending));
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 403, 404, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        }
        throw new ApiError(503, 'ADMIN_BACKEND_UNAVAILABLE');
      }
    }

    if (request.method === 'POST' && name === 'admin/users/role') {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      const input = await readBody(request);
      if (!input || !uuid(input.user_id) || !['administrador', 'asesor'].includes(input.role)) {
        throw new ApiError(400, 'INVALID_USER_ROLE');
      }
      try {
        return reply(await deps.admin.changeUserRole(user.id, input.user_id, input.role));
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 403, 404, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        }
        throw e;
      }
    }

    if (request.method === 'POST' && name === 'admin/catalog/publish') {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      const input = await readBody(request);
      if (!input || !uuid(input.owner_id) || !uuid(input.product_id) ||
          !Number.isSafeInteger(input.expected_revision) || input.expected_revision < 1) {
        throw new ApiError(400, 'INVALID_PUBLICATION');
      }
      try {
        return reply(await deps.admin.publishCatalogDraft(user.id, input.owner_id, input.product_id, input.expected_revision), 200, requestId);
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 403, 404, 409, 422, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'INVALID_PUBLICATION');
        }
        throw e;
      }
    }

    if (name === 'admin/catalog/prices' && ['GET', 'POST'].includes(request.method)) {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      try {
        if (request.method === 'GET') return reply(await deps.admin.referencePrices(user.id, search.get('id') ?? ''), 200, requestId);
        const input = await readBody(request);
        return reply(await deps.admin.publishReferencePrices(user.id, input?.id, input?.expected_version, input?.prices), 200, requestId);
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 403, 404, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        }
        throw e;
      }
    }

    if (name === 'admin/catalog/base-finishes' && ['GET', 'POST'].includes(request.method)) {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      try {
        if (request.method === 'GET') {
          const area = search.get('area');
          return reply(await deps.admin.baseFinishPrices(user.id, search.get('city'), area === null ? null : Number(area)), 200, requestId);
        }
        const input = await readBody(request);
        return reply(await deps.admin.publishBaseFinishPrices(user.id, input?.city, input?.area_m2, input?.expected_version, input?.prices), 200, requestId);
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (!(e instanceof ApiError) && error.status && [400, 403, 404, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        }
        throw e;
      }
    }

    if (name.startsWith('admin/catalog/references')) {
      const service = deps.references;
      if (!service) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      const action = `${request.method} ${path.slice(3).join('/')}`.trim();
      try {
        if (action === 'GET') {
          const id = search.get('id');
          return reply(await (id === null ? service.form() : service.get(user.id, id)), 200, requestId);
        }
        if (['POST', 'POST archive', 'POST photo'].includes(action)) {
          const input = await readBody(request);
          return reply(await (action === 'POST' ? service.save(user.id, input)
            : action === 'POST photo' ? service.upload(user.id, input)
            : service.setArchived(user.id, input?.id, input?.archived)), 200, requestId);
        }
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (!(e instanceof ApiError) && error.status && [400, 403, 404, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        }
        throw e;
      }
    }

    if (name.startsWith('admin/catalog/builder-units')) {
      const service = deps.builderUnits;
      if (!service) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      const action = `${request.method} ${path.slice(3).join('/')}`.trim();
      try {
        if (action === 'GET') return reply(await service.list(user.id), 200, requestId);
        if (['POST', 'POST plan', 'POST state'].includes(action)) {
          const input = await readBody(request);
          return reply(await (action === 'POST' ? service.save(user.id, input)
            : action === 'POST plan' ? service.upload(user.id, input)
            : service.setState(user.id, input?.id, input?.action)), 200, requestId);
        }
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (!(e instanceof ApiError) && error.status && [400, 403, 404, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        }
        throw e;
      }
    }

    if (request.method === 'GET' && name === 'admin/catalog/candidates') {
      if (!deps.admin) throw new ApiError(503, 'ADMIN_NOT_CONFIGURED');
      const offset = Number(search.get('offset') ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw new ApiError(400, 'INVALID_OFFSET');
      try { return reply(await deps.admin.listCatalogDrafts(user.id, offset), 200, requestId); }
      catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 403, 503].includes(error.status)) throw new ApiError(error.status, error.code ?? 'ADMIN_BACKEND_UNAVAILABLE');
        throw e;
      }
    }

    if (request.method === 'POST' && name === 'catalog/product-drafts') {
      if (!deps.catalogSave) throw new ApiError(503, 'CATALOG_EDITOR_NOT_CONFIGURED');
      const input = await readBody(request);
      if (!input || typeof input.id !== 'string') throw new ApiError(400, 'INVALID_CATALOG_EDIT');
      try {
        return reply(await deps.catalogSave(input.id, input.draft, user.id), 200, requestId);
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status === 400 || error.status === 409) {
          throw new ApiError(error.status, error.code ?? 'INVALID_CATALOG_EDIT');
        }
        throw e;
      }
    }

    const ownedRow = async (table: string, id: string) => {
      if (!uuid(id)) throw new ApiError(400, 'INVALID_ID');
      const rows = await upstream(`/rest/v1/${table}?id=eq.${id}&owner_id=eq.${user.id}&select=*&limit=1`);
      if (!rows[0] || rows[0].owner_id !== user.id) throw new ApiError(404, 'NOT_FOUND');
      return rows[0];
    };

    if (path.length === 3 && path[0] === 'drafts') {
      if (!deps.privateDrafts) throw new ApiError(503, 'PRIVATE_DRAFTS_NOT_CONFIGURED');
      if (!['catalog_product', 'image_plan', 'quotation_terms'].includes(path[1]) || path[2].length > 100) {
        throw new ApiError(400, 'INVALID_PRIVATE_DRAFT');
      }
      if (path[1] === 'image_plan') await ownedRow('project_visits', path[2]);
      if (path[1] === 'quotation_terms') await ownedRow('projects', path[2]);
      try {
        return reply(
          request.method === 'GET'
            ? await deps.privateDrafts.get(user.id, path[1], path[2])
            : await deps.privateDrafts.save(user.id, path[1], path[2], await readBody(request)),
          200,
          requestId,
        );
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 404, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'INVALID_PRIVATE_DRAFT');
        }
        throw e;
      }
    }

    if (request.method === 'GET' && name === 'rooms/progress') {
      if (!deps.rooms) throw new ApiError(503, 'ROOM_STORAGE_NOT_CONFIGURED');
      return reply(await deps.rooms.progress({ owner: user.id }), 200, requestId);
    }

    const syncing = request.method === 'POST' && name === 'rooms/sync';
    if (syncing || (path.length === 3 && path[0] === 'rooms' && ['configuration', 'photo-upload'].includes(path[2]))) {
      if (!syncing) await ownedRow('project_visits', path[1]);
      if (!deps.rooms) throw new ApiError(503, 'ROOM_STORAGE_NOT_CONFIGURED');
      try {
        if (syncing) {
          const input = await readBody(request);
          const project = (input as { project_id?: unknown } | null)?.project_id;
          if (!uuid(project)) throw new ApiError(400, 'INVALID_ROOM_CONFIGURATION');
          await ownedRow('projects', project);
          return reply(await deps.rooms.sync(user.id, input), 200, requestId);
        }
        if (path[2] === 'configuration') {
          return reply(
            request.method === 'GET'
              ? await deps.rooms.get(user.id, path[1])
              : await deps.rooms.save(user.id, path[1], await readBody(request)),
            200,
            requestId,
          );
        }
        if (request.method !== 'POST') throw new ApiError(405, 'METHOD_NOT_ALLOWED');
        return reply(await deps.rooms.upload(user.id, path[1], await readBody(request)), 200, requestId);
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 404, 405, 409, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'ROOM_STORAGE_NOT_CONFIGURED');
        }
        throw e;
      }
    }

    if (path.length === 3 && path[0] === 'rooms' && path[2] === 'renders') {
      await ownedRow('project_visits', path[1]);
      if (!deps.renders) throw new ApiError(503, 'RENDER_NOT_CONFIGURED');
      try {
        if (request.method === 'GET') {
          return reply(await deps.renders.list(user.id, path[1], permissions.canManageSettings));
        }
        const key = request.headers.get('idempotency-key');
        if (!uuid(key)) throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED');
        return reply(await deps.renders.start(user.id, path[1], await readBody(request), key), 202);
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 404, 409, 413, 415, 422, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'RENDER_NOT_CONFIGURED');
        }
        throw e;
      }
    }

    if (path[0] === 'quotations') {
      if (!deps.quotations) throw new ApiError(503, 'QUOTATION_NOT_CONFIGURED');
      try {
        if (request.method === 'POST' && path.length === 2 && ['preview', 'issue'].includes(path[1])) {
          const input = await readBody(request);
          const advisor = advisorOf(user.user_metadata);
          if (path[1] === 'preview') return reply(await deps.quotations.preview(user.id, input, advisor), 200, requestId);
          const key = request.headers.get('idempotency-key');
          if (!uuid(key)) throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED');
          return reply(await deps.quotations.issue(user.id, input, key, advisor), 201, requestId);
        }
        if (request.method === 'GET' && path.length === 1) {
          return reply(await deps.quotations.list(user.id, search.get('project_id') ?? '', Number(search.get('offset') ?? 0)), 200, requestId);
        }
        if (request.method === 'GET' && name === 'quotations/summary' && deps.quotations.summary) {
          return reply(await deps.quotations.summary(user.id), 200, requestId);
        }
        if (request.method === 'GET' && path.length === 2) {
          return reply(await deps.quotations.get(user.id, path[1]), 200, requestId);
        }
        throw new ApiError(404, 'ENDPOINT_NOT_FOUND');
      } catch (e) {
        const error = e as { status?: number; code?: string; issues?: unknown[] };
        if (error.status && [400, 404, 409, 422, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'QUOTATION_NOT_CONFIGURED', undefined, error.issues);
        }
        throw e;
      }
    }

    if (request.method === 'GET' && name === 'catalog/products') {
      const q = search.get('q')?.trim() ?? '';
      const offset = Number(search.get('offset') ?? 0);
      if (q.length > 120 || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000) {
        throw new ApiError(400, 'INVALID_SEARCH');
      }
      const filters = Object.fromEntries(
        ['category', 'space', 'material', 'finish', 'review', 'sort'].map((key) => [key, search.get(key) ?? '']),
      );
      if (Object.values(filters).some((v) => v.length > 120)) throw new ApiError(400, 'INVALID_SEARCH');
      const archived = search.get('archived');
      if (archived !== null) {
        if (!['include', 'only'].includes(archived)) throw new ApiError(400, 'INVALID_SEARCH');
        if (archived === 'only' && !permissions.canEditCatalog) throw new ApiError(403, 'ADMIN_REQUIRED');
        filters.archived = archived;
      }
      // Quien acaba de crear o eliminar una referencia consulta sin la copia en memoria de este servidor.
      if (permissions.canEditCatalog && search.get('fresh') === '1') filters.fresh = '1';

      try {
        if (deps.catalogSearch) {
          return reply(await deps.catalogSearch(q, offset, filters), 200, requestId);
        }
        if (deps.catalogPreview && search.get('source') === 'published') {
          // In a review workspace the canonical price book remains separate from staging.
          // Use the signed-in user's RLS policies for both tables.
          const params = new URLSearchParams({
            select: 'id,sku,name,category,description,prices:price_versions!inner(city,unit,unit_amount_minor,minor_unit_scale,valid_from,valid_until,is_test)',
            status: 'eq.published', 'prices.status': 'eq.published', 'prices.currency': 'eq.COP',
            order: 'name.asc,id.asc', offset: String(offset), limit: '26',
          });
          const rows = await upstream('/rest/v1/catalog_products?' + params);
          type Rate = PriceVersion & { minor_unit_scale: number; is_test?: boolean };
          const items = rows.slice(0, 25).map((p: { prices: Rate[] }) => ({
            ...p, unit: p.prices[0]?.unit, images: [], material: '', finish: '', dimensions: '',
            status: 'published', review_required: false,
            prices: p.prices.map(rate => ({
              city: rate.city, unit: rate.unit, valid_from: rate.valid_from,
              valid_until: rate.valid_until && new Date(Date.parse(rate.valid_until) - 86400000).toISOString().slice(0, 10),
              amount_cop: String(Number(rate.unit_amount_minor) / 10 ** rate.minor_unit_scale),
              ...(rate.is_test ? { test: true } : {}),
            })),
          }));
          return reply({ mode: 'published', items, next_offset: rows.length > 25 ? offset + 25 : null });
        }
        if (deps.catalogPreview) {
          // En un ambiente se ven los datos que cobra la cotización, sin las ediciones privadas del administrador.
          const editor = permissions.canEditCatalog && search.get('view') !== 'room' ? user.id : null;
          return reply(await deps.catalogPreview(q, offset, editor, filters), 200, requestId);
        }
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 503].includes(error.status)) {
          throw new ApiError(error.status, error.code ?? 'CATALOG_NOT_APPROVED');
        }
        throw e;
      }

      if (!isCatalogPublished) throw new ApiError(503, 'CATALOG_NOT_APPROVED');
      const params = new URLSearchParams({
        select: 'id,sku,name,category,description',
        status: 'eq.published',
        order: filters.sort === 'sku' ? 'sku.asc,id.asc' : 'name.asc,id.asc',
        limit: '25',
        offset: String(offset),
      });
      if (q) params.set('search_document', `wfts(spanish).${q}`);
      const categories = categorySources(filters.category);
      if (categories.length) params.set('category', 'in.(' + categories.map(v => JSON.stringify(v)).join(',') + ')');
      const rooms = roomSources(filters.space);
      if (rooms.length) params.set('applicable_spaces', 'ov.{' + rooms.map(v => JSON.stringify(v)).join(',') + '}');
      const items = await upstream(`/rest/v1/catalog_products?${params}`);
      return reply(
        {
          mode: 'published',
          facets: { category: [], material: [], finish: [] },
          total: null,
          items,
          next_offset: items.length === 25 ? offset + 25 : null,
        },
        200,
        requestId,
      );
    }

    if (request.method === 'GET' && name === 'prices/resolve') {
      const project = await ownedRow('projects', search.get('project_id') ?? '');
      const productId = search.get('product_id') ?? '';
      if (!uuid(productId)) throw new ApiError(400, 'INVALID_PRODUCT');
      if (!project.execution_date) throw new ApiError(422, 'EXECUTION_DATE_REQUIRED');
      if (!isCatalogPublished) throw new ApiError(503, 'PRICES_NOT_APPROVED');
      const params = new URLSearchParams({
        select: '*',
        product_id: `eq.${productId}`,
        city: `eq.${project.city}`,
        status: 'eq.published',
        valid_from: `lte.${project.execution_date}`,
        or: `(valid_until.is.null,valid_until.gt.${project.execution_date})`,
        limit: '2',
      });
      const rows: PriceVersion[] = await upstream(`/rest/v1/price_versions?${params}`);
      const result = resolvePrice(rows, productId, project.city, project.execution_date);
      return reply(
        result,
        result.status === 'available' ? 200 : result.status === 'ambiguous_price' ? 409 : 422,
        requestId,
      );
    }

    if (request.method === 'POST' && path.length === 3 && path[0] === 'rooms' && path[2] === 'render-jobs') {
      const input = await readBody(request);
      if (!validateRender(input) || input.room_id !== path[1]) throw new ApiError(400, 'INVALID_RENDER_REQUEST');
      const idempotencyKey = request.headers.get('idempotency-key');
      if (!uuid(idempotencyKey)) throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED');
      const visit = await ownedRow('project_visits', path[1]);
      if (visit.revision !== input.source_revision) throw new ApiError(409, 'REVISION_CONFLICT');
      if (!deps.queue) throw new ApiError(503, 'RENDER_NOT_CONFIGURED');
      let job;
      try {
        job = await deps.queue.enqueue(input, {
          ownerId: user.id,
          idempotencyKey,
          fingerprint: await renderFingerprint(input),
        });
      } catch (e) {
        const error = e as { status?: number; code?: string };
        if (error.status && [400, 404, 409, 429, 503].includes(error.status)) throw new ApiError(error.status, error.code ?? 'INVALID_RENDER');
        throw e;
      }
      return reply(
        { ...job, source_revision: input.source_revision, status_url: `/api/v1/render-jobs/${job.job_id}` },
        202,
        requestId,
      );
    }

    if (request.method === 'POST' && name === 'assets/upload-intents') {
      const input = await readBody(request);
      if (
        !input ||
        typeof input !== 'object' ||
        !uuid(input.room_id) ||
        !['image/jpeg', 'image/png'].includes(input.mime_type) ||
        !Number.isInteger(input.size_bytes) ||
        input.size_bytes < 1 ||
        input.size_bytes > 12 * 1024 * 1024 ||
        !/^[0-9a-f]{64}$/i.test(input.sha256)
      ) {
        throw new ApiError(400, 'INVALID_ASSET');
      }
      await ownedRow('project_visits', input.room_id);
      throw new ApiError(503, 'PRIVATE_STORAGE_NOT_CONFIGURED');
    }

    if (request.method === 'POST' && name === 'references/search') {
      const input = await readBody(request);
      if (
        !input ||
        typeof input !== 'object' ||
        typeof input.query !== 'string' ||
        !input.query.trim() ||
        input.query.length > 500 ||
        !uuid(input.project_id)
      ) {
        throw new ApiError(400, 'INVALID_SEARCH');
      }
      await ownedRow('projects', input.project_id);
      throw new ApiError(503, 'RAG_INDEX_NOT_APPROVED');
    }

    if (request.method === 'GET' && path[0] === 'render-jobs' && path.length === 2) {
      if (!uuid(path[1])) throw new ApiError(400, 'INVALID_ID');
      if (!deps.queue) throw new ApiError(503, 'RENDER_NOT_CONFIGURED');
      const job = await deps.queue.get(path[1], user.id);
      if (!job) throw new ApiError(404, 'NOT_FOUND');
      return reply(job, 200, requestId);
    }

    throw new ApiError(404, 'ENDPOINT_NOT_FOUND');
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 503;
    return reply(
      {
        error: {
          code: e instanceof ApiError ? e.code : 'BACKEND_UNAVAILABLE',
          request_id: requestId,
          retryable: status === 503 || status === 429,
          ...(e instanceof ApiError && e.issues?.length ? { issues: e.issues } : {}),
        },
      },
      status,
      requestId,
      e instanceof ApiError ? e.retryAfter : undefined,
    );
  }
}
