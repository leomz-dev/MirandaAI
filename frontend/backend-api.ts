// Only server Route Handlers import this bridge. No provider secrets enter client code.
export { handleApi } from '../backend/src/api';
export { catalogPreview } from '../backend/src/catalog-preview';
export { catalogEditor } from '../backend/src/catalog-editor';
export { roomService } from '../backend/src/room-configuration';
export { privateDraftService } from '../backend/src/private-drafts';
