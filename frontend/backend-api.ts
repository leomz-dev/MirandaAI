// Only server Route Handlers import this bridge. No provider secrets enter client code.
export { handleApi } from '../backend/src/api';
export { loadBackendRuntimeConfig } from '../backend/src/config';
export { catalogService } from '../backend/src/catalog';
export { catalogPreview, refreshCatalogIndex } from '../backend/src/catalog-preview';
export { roomService } from '../backend/src/room-configuration';
export { privateDraftService } from '../backend/src/private-drafts';
export { quotationService } from '../backend/src/quotations';
export { teamWorkspaceService } from '../backend/src/team-workspace';
export { adminService } from '../backend/src/admin';
export { catalogReferenceService } from '../backend/src/catalog-references';
export { builderUnitService } from '../backend/src/builder-units';
export { rateLimitService } from '../backend/src/rate-limit';
export { renderQueueService } from '../backend/src/render-queue';
export { roomRenderService, roomRenderSettings } from '../backend/src/room-renders';
export { openaiRenderProvider } from '../backend/src/openai-images';
