import { after } from 'next/server';
import {
  handleApi,
  loadBackendRuntimeConfig,
  catalogService,
  catalogPreview,
  refreshCatalogIndex,
  roomService,
  privateDraftService,
  quotationService,
  adminService,
  catalogReferenceService,
  builderUnitService,
  teamWorkspaceService,
  rateLimitService,
  renderQueueService,
  roomRenderService,
  roomRenderSettings,
  openaiRenderProvider,
} from '../../../../backend-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// El render continúa después de responder; el resto de rutas termina en segundos.
export const maxDuration = 300;

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const cfg = await loadBackendRuntimeConfig();
  const hasSecret = cfg.secretKey.startsWith('sb_secret_') && !!cfg.url;

  const privateDrafts = hasSecret
    ? privateDraftService(cfg.url, cfg.secretKey, cfg.allowedOrigin)
    : undefined;

  const rooms =
    cfg.roomConfigurationEnabled && hasSecret
      ? roomService(cfg.url, cfg.secretKey, cfg.allowedOrigin)
      : undefined;

  const quotations =
    cfg.quotationsEnabled && hasSecret
      ? quotationService(cfg.url, cfg.secretKey, cfg.allowedOrigin)
      : undefined;

  const settings = roomRenderSettings();
  const renders = rooms
    ? roomRenderService({
        origin: cfg.url,
        secret: cfg.secretKey,
        allowedOrigin: cfg.allowedOrigin,
        provider: settings.apiKey ? openaiRenderProvider(settings.apiKey, settings) : undefined,
        model: settings.model,
        budgetMicros: settings.budgetMicros,
        reserveMicros: settings.reserveMicros,
        assetsBucket: process.env.MIRANDA_CATALOG_ASSETS_BUCKET,
        defer: (task) => after(task),
      })
    : undefined;

  const adminBase = hasSecret ? adminService(cfg.url, cfg.secretKey, cfg.allowedOrigin) : undefined;
  const admin = adminBase && {
    ...adminBase,
    publishReferencePrices: async (...input: Parameters<typeof adminBase.publishReferencePrices>) => {
      const saved = await adminBase.publishReferencePrices(...input);
      refreshCatalogIndex();
      return saved;
    },
  };

  const referencesBase = cfg.catalogMode === 'staging_review' && hasSecret
    ? catalogReferenceService(cfg.url, cfg.secretKey, cfg.allowedOrigin) : undefined;
  const references = referencesBase && {
    ...referencesBase,
    save: async (...input: Parameters<typeof referencesBase.save>) => {
      const saved = await referencesBase.save(...input);
      refreshCatalogIndex();
      return saved;
    },
    setArchived: async (...input: Parameters<typeof referencesBase.setArchived>) => {
      const saved = await referencesBase.setArchived(...input);
      refreshCatalogIndex();
      return saved;
    },
  };

  const publishedCatalog =
    cfg.catalogMode === 'published' && hasSecret
      ? catalogService(cfg.url, cfg.secretKey, {
          allowedOrigin: cfg.allowedOrigin,
          assetsBucket: process.env.MIRANDA_CATALOG_ASSETS_BUCKET,
        })
      : undefined;

  return handleApi(
    request,
    (await context.params).path,
    {
      url: cfg.url,
      key: cfg.publishableKey,
      healthKey: cfg.secretKey,
      catalogEnabled: cfg.catalogMode === 'published',
      catalogMode: cfg.catalogMode,
      allowedOrigin: cfg.allowedOrigin,
    },
    {
      privateDrafts: privateDrafts
        ? {
            get: (owner, kind, key) => privateDrafts.get(owner, kind, key),
            save: (owner, kind, key, input) => privateDrafts.save(owner, kind, key, input),
          }
        : undefined,
      rooms: rooms
        ? {
            get: (owner, room) => rooms.get(owner, room),
            save: (owner, room, input) => rooms.save(owner, room, input),
            upload: (owner, room, input) => rooms.upload(owner, room, input),
            sync: (owner, input) => rooms.sync(owner, input),
            progress: (filter) => rooms.progress(filter),
          }
        : undefined,
      renders,
      catalogSearch: publishedCatalog
        ? (query, offset, filters) => publishedCatalog.search(query, offset, filters)
        : undefined,
      catalogPreview:
        cfg.catalogMode === 'staging_review' && hasSecret
          ? async (query, offset, owner, filters) => {
              const edits = owner && privateDrafts ? await privateDrafts.catalog(owner) : {};
              return catalogPreview(
                cfg.url,
                cfg.secretKey,
                query,
                offset,
                edits,
                filters,
                cfg.allowedOrigin,
              );
            }
          : undefined,
      catalogSave:
        cfg.catalogMode !== 'disabled' && privateDrafts
          ? (id, input, owner) => privateDrafts.saveCatalog(owner, id, input)
          : undefined,
      quotations: quotations
        ? {
            preview: (owner, input, advisor) => quotations.preview(owner, input as never, advisor),
            issue: (owner, input, key, advisor) => quotations.issue(owner, input as never, key, advisor),
            summary: (owner) => quotations.summary(owner),
            get: (owner, id) => quotations.get(owner, id),
            list: (owner, projectId, offset) => quotations.list(owner, projectId, offset),
          }
        : undefined,
      admin,
      references,
      builderUnits: hasSecret ? builderUnitService(cfg.url, cfg.secretKey, cfg.allowedOrigin) : undefined,
      workspace: hasSecret ? teamWorkspaceService(cfg.url, cfg.secretKey, cfg.allowedOrigin, {
        rooms: !!rooms, quotations: !!quotations,
      }) : undefined,
      rateLimit: process.env.MIRANDA_RATE_LIMIT === 'true' && hasSecret
        ? rateLimitService(cfg.url, cfg.secretKey, cfg.allowedOrigin)
        : undefined,
      queue: process.env.MIRANDA_RENDER_QUEUE === 'true' &&
        process.env.MIRANDA_RENDER_WORKER_READY === 'true' && hasSecret
        ? renderQueueService(cfg.url, cfg.secretKey, cfg.allowedOrigin)
        : undefined,
    },
  );
}

export const POST = GET;
