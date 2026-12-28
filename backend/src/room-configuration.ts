import { uuid } from './domain.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { sanitizeImage } from './image-processing.ts';
import { createHash } from 'node:crypto';
import { chosenFinishes, normalizeFinishes, selectionKey, shownWork, validFinishes, type RoomFinishes } from './project-scope.ts';
import { roomChoices, type RoomChoices } from './room-progress.ts';

export type RoomSelection = { product_id: string; quantity: string; unit: 'unit' | 'm2' | 'ml'; target: string };
export type RoomConfiguration = {
  expected_revision: number;
  source_revision: number;
  expected_project_revision: number;
  selection: RoomSelection[];
  photo_key: string | null;
  /** Cielo raso, altura de enchape, tipo de piso y confirmación del resumen. */
  finishes?: RoomFinishes;
  /** Render que ve el cliente en la presentación en lugar de la foto actual. */
  render_id?: string | null;
};

export class RoomError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const isStagingProductId = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f-]{36}:\d{1,4}$/i.test(id);

export const isValidProductId = (id: unknown): id is string =>
  uuid(id) || isStagingProductId(id);

export function validRoomConfiguration(v: unknown): v is RoomConfiguration {
  if (!v || typeof v !== 'object') return false;
  const d = v as RoomConfiguration;
  return (
    Number.isSafeInteger(d.expected_project_revision) &&
    d.expected_project_revision > 0 &&
    Number.isSafeInteger(d.expected_revision) &&
    d.expected_revision >= 0 &&
    Number.isSafeInteger(d.source_revision) &&
    d.source_revision > 0 &&
    (d.photo_key === null || typeof d.photo_key === 'string') &&
    validFinishes(d.finishes) &&
    (d.render_id === undefined || d.render_id === null || uuid(d.render_id)) &&
    Array.isArray(d.selection) &&
    d.selection.length <= 20 &&
    d.selection.every(
      (s) =>
        s &&
        isValidProductId(s.product_id) &&
        ['unit', 'm2', 'ml'].includes(s.unit) &&
        typeof s.quantity === 'string' &&
        /^\d{1,6}(\.\d{1,3})?$/.test(s.quantity) &&
        Number(s.quantity) > 0 &&
        (s.unit !== 'unit' || Number.isInteger(Number(s.quantity))) &&
        typeof s.target === 'string' &&
        !!s.target.trim() &&
        s.target.length <= 80,
    ) &&
    // El mismo producto puede ir en el piso y en la pared, pero una sola vez por zona.
    new Set(d.selection.map(selectionKey)).size === d.selection.length
  );
}

type SavedRoom = { selection?: (RoomSelection & { name?: string })[]; finishes?: unknown };
type RenderedProduct = { product_id?: string; name?: string; target?: string };
/** El render muestra unos acabados concretos: si después se cambiaron, ya no representa la propuesta. */
export function renderMatches(request: { products?: RenderedProduct[]; finishes?: unknown } | null | undefined, room: SavedRoom) {
  if (!request) return false;
  const products = request.products ?? [];
  const known = products.filter((p): p is { product_id: string; target: string } => !!p.product_id && !!p.target);
  if (known.length === products.length) {
    return shownWork(known, normalizeFinishes(request.finishes)) === shownWork(room.selection ?? [], normalizeFinishes(room.finishes));
  }
  // Los primeros renders no guardaban la referencia: solo se pueden comparar por zona y nombre.
  const list = (items: RenderedProduct[] | undefined, finishes: unknown) => [
    ...(items ?? []).map((p) => `${p.target?.trim()}|${p.name?.trim()}`),
    ...chosenFinishes(normalizeFinishes(finishes)).map((f) => `${f.target}|${f.name}`),
  ].sort().join('\n').toLocaleLowerCase('es');
  return list(products, request.finishes) === list(room.selection, room.finishes);
}

export function roomService(origin: string, secret: string, allowedOrigin?: string) {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) {
    throw new RoomError(503, 'ROOM_STORAGE_NOT_CONFIGURED');
  }
  async function api(path: string, body?: unknown) {
    const r = await fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: secret, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new RoomError(503, 'ROOM_STORAGE_NOT_CONFIGURED');
    return r.json();
  }
  function photoPath(key: unknown, owner: string, room: string) {
    return typeof key === 'string' && new RegExp(`^${owner}/${room}/[0-9a-f-]{36}\\.(jpg|png)$`).test(key);
  }
  async function sign(key: string) {
    const d = await api(`/storage/v1/object/sign/room-draft-photos/${key}`, { expiresIn: 600 });
    return `${origin}/storage/v1${d.signedURL}`;
  }
  const saved = async (owner: string, room: string) =>
    (await api(`/rest/v1/room_configuration_drafts?room_id=eq.${room}&owner_id=eq.${owner}&select=snapshot&limit=1`))[0]?.snapshot;
  async function renderOf(owner: string, room: string, id: string) {
    const rows = await api(`/rest/v1/room_renders?id=eq.${id}&room_id=eq.${room}&owner_id=eq.${owner}&status=eq.succeeded&select=id,storage_key,request&limit=1`);
    return rows[0]?.storage_key === `${owner}/${room}/${id}.jpg` ? rows[0] : null;
  }
  /** El render elegido para la presentación. Si algo falla, el ambiente se muestra con su foto. */
  async function chosenRender(owner: string, room: string, snapshot: SavedRoom & { render_id?: string } | undefined) {
    if (!uuid(snapshot?.render_id)) return {};
    try {
      const render = await renderOf(owner, room, snapshot.render_id);
      if (!render) return {};
      if (!renderMatches(render.request, snapshot)) return { render_outdated: true };
      const signed = await api(`/storage/v1/object/sign/room-renders/${render.storage_key}`, { expiresIn: 3600 });
      return signed.signedURL ? { render_url: `${origin}/storage/v1${signed.signedURL}`, ...(render.request?.view_key ? { render_from_plan: true } : {}) } : {};
    } catch { return {}; }
  }
  return {
    /** Lo elegido en cada ambiente guardado: todos los del propietario o solo los indicados. */
    async progress(filter: { owner: string } | { rooms: string[] }): Promise<Record<string, RoomChoices>> {
      const queries: string[] = [];
      if ('owner' in filter) queries.push(`owner_id=eq.${filter.owner}`);
      // En lotes: los identificadores viajan en la dirección de la consulta.
      else for (let i = 0; i < filter.rooms.length; i += 100) queries.push(`room_id=in.(${filter.rooms.slice(i, i + 100).join(',')})`);
      const result: Record<string, RoomChoices> = {};
      const limit = 500;
      for (const query of queries) {
        for (let offset = 0; ; offset += limit) {
          const rows = await api(`/rest/v1/room_configuration_drafts?${query}&select=room_id,selection:snapshot->selection,finishes:snapshot->finishes&order=room_id&limit=${limit}&offset=${offset}`);
          for (const row of rows) result[row.room_id] = roomChoices(row);
          if (rows.length < limit) break;
        }
      }
      return result;
    },
    async get(owner: string, room: string) {
      if (!uuid(owner) || !uuid(room)) throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
      const rows = await api(`/rest/v1/room_configuration_drafts?room_id=eq.${room}&owner_id=eq.${owner}&select=*&limit=1`);
      const record = rows[0] ?? null;
      const key = record?.snapshot?.photo_key;
      const render = await chosenRender(owner, room, record?.snapshot);
      if (key && !photoPath(key, owner, room)) {
        return { record: { ...record, snapshot: { ...record.snapshot, photo_key: null } }, photo_url: null, ...render };
      }
      return { record, photo_url: key ? await sign(key) : null, ...render };
    },
    async upload(owner: string, room: string, input: unknown) {
      const payload = (input && typeof input === 'object' ? input : {}) as {
        mime_type?: unknown;
        size_bytes?: unknown;
      };
      if (
        !['image/jpeg', 'image/png'].includes(String(payload.mime_type)) ||
        !Number.isInteger(payload.size_bytes) ||
        (payload.size_bytes as number) < 1 ||
        (payload.size_bytes as number) > 12582912
      ) {
        throw new RoomError(400, 'INVALID_ROOM_PHOTO');
      }
      const key = `${owner}/${room}/${crypto.randomUUID()}.${payload.mime_type === 'image/png' ? 'png' : 'jpg'}`;
      const d = await api(`/storage/v1/object/upload/sign/room-draft-photos/${key}`, {});
      return { photo_key: key, upload_url: `${origin}/storage/v1${d.url}` };
    },
    async save(owner: string, room: string, input: unknown) {
      if (!uuid(owner) || !uuid(room) || !validRoomConfiguration(input)) {
        throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
      }
      if (input.photo_key && !photoPath(input.photo_key, owner, room)) {
        throw new RoomError(400, 'INVALID_ROOM_PHOTO');
      }
      const canonicalIds = [...new Set(input.selection.map((s) => s.product_id).filter(uuid))];
      const stagingIds = [...new Set(input.selection.map((s) => s.product_id).filter((id) => !uuid(id)))];

      const publishedById = new Map<string, { id: string; sku: string; name: string }>();
      if (canonicalIds.length) {
        const rows = await api(
          `/rest/v1/catalog_products?status=eq.published&id=in.(${canonicalIds.join(',')})&select=id,sku,name`,
        );
        for (const p of rows) publishedById.set(p.id, p);
      }

      const stagingByKey = new Map<string, { sku: string; name: string }>();
      if (stagingIds.length) {
        // Legacy staging references remain supported during migration, never as tariff authority.
        // Solo las elegidas: el catálogo crece y una respuesta trae como mucho 1000 filas. Incluye las eliminadas que el ambiente ya tenía.
        const [batches, sourceRows] = [0, 1].map((part) => [...new Set(stagingIds.map((id: string) => id.split(':')[part]))].join(','));
        const stagingRows = await api(`/rest/v1/catalog_import_staging?batch_id=in.(${batches})&source_row=in.(${sourceRows})&select=batch_id,source_row,product_data`);
        for (const p of stagingRows) {
          stagingByKey.set(`${p.batch_id}:${p.source_row}`, {
            sku: p.product_data.ID_Producto,
            name: p.product_data.Nombre_Comercial,
          });
        }
      }

      const selection = input.selection.map((s) => {
        if (uuid(s.product_id)) {
          const p = publishedById.get(s.product_id);
          if (!p) throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
          return { ...s, sku: p.sku, name: p.name, approval: 'approved' };
        }
        const p = stagingByKey.get(s.product_id);
        if (!p) throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
        return { ...s, sku: p.sku, name: p.name, approval: 'pending_review' };
      });

      let sanitizedPhoto: Uint8Array | null = null;
      if (input.photo_key) {
        const r = await fetch(`${origin}/storage/v1/object/authenticated/room-draft-photos/${input.photo_key}`, {
          headers: { apikey: secret },
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok || Number(r.headers.get('content-length')) > 12582912) {
          throw new RoomError(400, 'INVALID_ROOM_PHOTO');
        }
        const bytes = new Uint8Array(await r.arrayBuffer());
        const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
        const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
        if (!bytes.length || bytes.length > 12582912 || !(input.photo_key.endsWith('.jpg') ? jpeg : png)) {
          throw new RoomError(400, 'INVALID_ROOM_PHOTO');
        }
        try {
          sanitizedPhoto = await sanitizeImage(bytes, jpeg ? 'image/jpeg' : 'image/png');
        } catch { throw new RoomError(400, 'INVALID_ROOM_PHOTO'); }
        const stored = await fetch(`${origin}/storage/v1/object/room-draft-photos/${input.photo_key}`, {
          method: 'POST',
          headers: { apikey: secret, 'Content-Type': jpeg ? 'image/jpeg' : 'image/png', 'x-upsert': 'true' },
          body: new Uint8Array(sanitizedPhoto),
          cache: 'no-store',
          signal: AbortSignal.timeout(15000),
        });
        if (!stored.ok) throw new RoomError(503, 'ROOM_PHOTO_SANITIZE_FAILED');
      }

      const visits = await api(`/rest/v1/project_visits?id=eq.${room}&owner_id=eq.${owner}&select=project_id&limit=1`);
      if (!visits[0]) throw new RoomError(404, 'NOT_FOUND');
      const projects = await api(
        `/rest/v1/projects?id=eq.${visits[0].project_id}&owner_id=eq.${owner}&select=revision,city,execution_date&limit=1`,
      );
      if (!projects[0]) throw new RoomError(404, 'NOT_FOUND');
      const project = projects[0];
      if (project.revision !== input.expected_project_revision) {
        throw new RoomError(409, 'REVISION_CONFLICT');
      }
      let photoAssetId: string | null = null;
      if (input.photo_key && sanitizedPhoto && process.env.MIRANDA_RENDER_ASSET_REGISTRY === 'true') {
        const registered = await api('/rest/v1/rpc/register_room_photo', {
          p_owner_id: owner,
          p_room_id: room,
          p_storage_key: input.photo_key,
          p_sha256: createHash('sha256').update(sanitizedPhoto).digest('hex'),
          p_mime_type: input.photo_key.endsWith('.jpg') ? 'image/jpeg' : 'image/png',
          p_size_bytes: sanitizedPhoto.length,
        });
        if (registered.status !== 'verified') throw new RoomError(503, 'ROOM_PHOTO_REGISTRY_FAILED');
        photoAssetId = registered.asset_id;
      }
      const finishes = normalizeFinishes(input.finishes);
      let renderId = input.render_id ?? null;
      const oldTab = { wall: !!input.finishes && !('wall' in input.finishes), render: !('render_id' in input) };
      if (oldTab.wall || oldTab.render) {
        // Una pestaña abierta antes de existir estas opciones no las conoce: se conserva lo guardado.
        const before = await saved(owner, room);
        if (oldTab.wall) finishes.wall = normalizeFinishes(before?.finishes).wall;
        if (oldTab.render) renderId = uuid(before?.render_id) ? before.render_id : null;
      } else if (renderId && !(await renderOf(owner, room, renderId))) {
        throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
      }
      const { wall, ...others } = finishes;
      const result = await api('/rest/v1/rpc/save_room_configuration_draft', {
        p_owner_id: owner,
        p_room_id: room,
        p_expected_revision: input.expected_revision,
        p_source_revision: input.source_revision,
        p_snapshot: {
          photo_key: input.photo_key,
          photo_asset_id: photoAssetId,
          selection,
          // Sin estucado se omite la clave, igual que en lo guardado antes, para reconocer un reintento idéntico.
          finishes: wall ? finishes : others,
          ...(renderId ? { render_id: renderId } : {}),
          project_revision: project.revision,
          city: project.city,
          execution_date: project.execution_date,
        },
      });
      if (!['saved', 'replayed'].includes(result.status)) {
        throw new RoomError(
          result.status === 'not_found' ? 404 : 409,
          result.status === 'source_revision_conflict' ? 'REVISION_CONFLICT' : 'ROOM_REVISION_CONFLICT',
        );
      }
      return { ...result, photo_asset_id: photoAssetId, photo_url: input.photo_key ? await sign(input.photo_key) : null };
    },
  };
}
