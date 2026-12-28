import { uuid } from './domain.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { sanitizeImage } from './image-processing.ts';
import { createHash } from 'node:crypto';
import { chosenFinishes, normalizeFinishes, selectionKey, shownWork, validFinishes, type RoomFinishes } from './project-scope.ts';
import { roomChoices, type RoomChoices } from './room-progress.ts';
import { areaOf, carried, choiceKey, follows, isEmptyPart, needsReview, partKey, refitted, roomRoles, sameMeasures, settledMeasures, sharedChoice, sharedParts, validSharedParts, withOrigin, withOwnTiles, withShared, type Measures, type RoomContent, type SharedChoice, type SharedPart, type Spread } from './shared-finishes.ts';

export type RoomSelection = { product_id: string; quantity: string; unit: 'unit' | 'm2' | 'ml'; target: string; name?: string; category?: string };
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
  /** Piso o paredes que se acaban de elegir: van a todos los ambientes que los comparten. */
  share?: SharedPart[];
  /** El ambiente cambió de medidas y nadie ha revisado todavía las cantidades que no se calculan solas. */
  review_quantities?: boolean;
  /** Medidas con las que se calcularon las cantidades. */
  measures?: Measures;
};
/** Lo que el resto del proyecto tiene en piso y paredes. */
export type SharedChoices<L extends RoomSelection = RoomSelection> = Record<SharedPart, SharedChoice<L> | null>;
const MAX_LINES = 20;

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

const validMeasures = (value: unknown) => value === undefined || (!!value && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([side, text]) => ['width', 'length', 'height'].includes(side) && typeof text === 'string' && text.length <= 40));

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
    (d.share === undefined || validSharedParts(d.share)) &&
    (d.review_quantities === undefined || typeof d.review_quantities === 'boolean') &&
    validMeasures(d.measures) &&
    d.selection.length <= MAX_LINES &&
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

type SavedRoom = { selection?: RoomSelection[]; finishes?: unknown; measures?: Measures; review_quantities?: boolean };
type VisitRow = { id: string; project_id: string; space?: string | null; width?: string; length?: string; wall_height?: string; revision: number };
type ConfigRow = { room_id: string; revision: number; source_revision: number; snapshot: SavedRoom };
const measuresOf = (visit: VisitRow): Measures => ({ width: visit.width ?? '', length: visit.length ?? '', height: visit.wall_height ?? '' });
const sides = (measures?: Measures) => Object.values(measures ?? {}).some(Boolean);
const contentOf = (snapshot: SavedRoom | null | undefined, space?: string | null): RoomContent<RoomSelection> =>
  withOwnTiles({ selection: snapshot?.selection ?? [], finishes: normalizeFinishes(snapshot?.finishes) }, roomRoles(space));
/** Lo que no se ha elegido se omite, igual que en lo guardado antes de existir cada opción, para reconocer un reintento idéntico. */
function compact(finishes: RoomFinishes) {
  const { wall, floor_from, wall_from, ...others } = finishes;
  return { ...others, ...(wall ? { wall } : {}), ...(floor_from ? { floor_from } : {}), ...(wall_from ? { wall_from } : {}) };
}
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
  const roomFields = 'id,project_id,space,width,length,wall_height,revision';
  /** Solo las filas elegidas: el catálogo crece y una respuesta trae como mucho 1000. Incluye las eliminadas que un ambiente ya tenía. */
  function stagingRows(ids: string[], fields: string) {
    const [batches, rows] = [0, 1].map((part) => [...new Set(ids.map((id) => id.split(':')[part]))].join(','));
    return api(`/rest/v1/catalog_import_staging?batch_id=in.(${batches})&source_row=in.(${rows})&select=batch_id,source_row,${fields}`);
  }
  /** Lo guardado antes de esta regla no dice de qué categoría es cada producto, y su zona puede engañar. */
  async function addCategories(configs: { snapshot?: SavedRoom | null }[]) {
    const lines = configs.flatMap((config) => config.snapshot?.selection ?? []).filter((line) => !line.category && isValidProductId(line.product_id));
    if (!lines.length) return;
    const ids = [...new Set(lines.map((line) => line.product_id))];
    const published = ids.filter(uuid), staged = ids.filter((id) => !uuid(id));
    const [products, imported] = await Promise.all([
      published.length ? api(`/rest/v1/catalog_products?id=in.(${published.join(',')})&select=id,category`) : [],
      staged.length ? stagingRows(staged, 'category:product_data->>Categoria') : [],
    ]) as [{ id: string; category?: string }[], { batch_id: string; source_row: number; category?: string }[]];
    const known = new Map([...products.map((p) => [p.id, p.category] as const), ...imported.map((p) => [`${p.batch_id}:${p.source_row}`, p.category] as const)]);
    for (const line of lines) {
      const category = known.get(line.product_id);
      if (category) line.category = category;
    }
  }
  type ProjectRoom = { visit: VisitRow; config?: ConfigRow };
  /** Los ambientes del proyecto con lo que tienen guardado. */
  async function roomsOf(owner: string, project: string): Promise<ProjectRoom[]> {
    const visits = ((await api(`/rest/v1/project_visits?project_id=eq.${project}&owner_id=eq.${owner}&select=${roomFields}&order=created_at.asc,id.asc&limit=500`)) as VisitRow[])
      .filter((visit) => visit.id);
    const configs: ConfigRow[] = [];
    // En lotes: los identificadores viajan en la dirección de la consulta.
    for (let i = 0; i < visits.length; i += 100) {
      configs.push(...await api(`/rest/v1/room_configuration_drafts?owner_id=eq.${owner}&room_id=in.(${visits.slice(i, i + 100).map((v) => v.id).join(',')})&select=room_id,revision,source_revision,snapshot`));
    }
    await addCategories(configs);
    return visits.map((visit) => ({ visit, config: configs.find((config) => config.room_id === visit.id) }));
  }
  /**
   * Piso y paredes del proyecto. Si hay varios, de cuando se elegían por separado, valen los de más
   * ambientes y, en un empate, los del primero: la fecha del último guardado cambiaría al completar otros.
   */
  function projectChoices(rooms: ProjectRoom[]): SharedChoices {
    const common = (part: SharedPart) => {
      const chosen = rooms.filter(({ visit, config }) => config && roomRoles(visit.space)?.[part] === 'common')
        .map(({ visit, config }) => contentOf(config!.snapshot, visit.space)).filter((content) => !isEmptyPart(content, part));
      const uses = (content: RoomContent) => chosen.filter((other) => partKey(other, part) === partKey(content, part)).length;
      return chosen.length ? sharedChoice(chosen.reduce((best, content) => (uses(content) > uses(best) ? content : best)), part) : null;
    };
    return { piso: common('piso'), paredes: common('paredes') };
  }
  /** Lo que tiene el resto del proyecto, visto desde un ambiente. */
  async function sharedFor(owner: string, room: string) {
    const visit = (await api(`/rest/v1/project_visits?id=eq.${room}&owner_id=eq.${owner}&select=project_id&limit=1`))[0];
    return projectChoices(visit ? (await roomsOf(owner, visit.project_id)).filter((item) => item.visit.id !== room) : []);
  }
  /**
   * Lleva el piso y las paredes a los ambientes que los comparten, con las medidas de cada uno.
   * Repetirlo no cambia nada: si se corta a la mitad, el mismo pedido lo termina.
   */
  async function spread(owner: string, projectId: string, skip: string[], choicesIn: (rooms: ProjectRoom[]) => Partial<SharedChoices>,
    /** Solo completa lo que falta: no cambia un piso que ya se eligió. */
    fillOnly = false): Promise<Spread> {
    const done: Spread['rooms'] = {};
    for (let attempt = 0; attempt < 4; attempt++) {
      const [projects, rooms] = await Promise.all([
        api(`/rest/v1/projects?id=eq.${projectId}&owner_id=eq.${owner}&select=revision,city,execution_date,project_type&limit=1`),
        roomsOf(owner, projectId),
      ]);
      const project = projects[0];
      if (!project) throw new RoomError(404, 'NOT_FOUND');
      const choices = choicesIn(rooms);
      const waiting: string[] = [];
      const results = await Promise.all(rooms.filter(({ visit }) => !skip.includes(visit.id)).map(async ({ visit, config }) => {
        const roles = roomRoles(visit.space);
        const before = contentOf(config?.snapshot, visit.space);
        const wanted = sharedParts.filter((part) => choices[part] && follows(roles?.[part], before, part) &&
          (!fillOnly || roles?.[part] === 'flexible' || isEmptyPart(before, part)));
        const byArea = project.project_type === 'obra_gris', known = config?.snapshot.measures, measures = settledMeasures(known, measuresOf(visit));
        // Con las medidas con que se calculó se sabe qué cubría toda la superficie; sin ellas, solo que algo cambió.
        const changed = known ? !sameMeasures(known, measures) : !!config && config.source_revision !== visit.revision;
        const selection = known && changed && !byArea ? refitted(before.selection, known, measures) : before.selection;
        let next = selection === before.selection ? before : { ...before, selection };
        if (!roles || (!wanted.length && next === before)) return true;
        for (const part of wanted) {
          const choice = choices[part]!;
          if (partKey(next, part) === choiceKey(choice, part)) continue;
          const filled = withShared(next, choice, part, { measures, byArea, stale: changed && !known });
          if (filled && filled.selection.length <= MAX_LINES) next = filled;
          // Medido y sin superficie libre, sus zonas particulares ya lo cubren todo: no espera nada.
          else if (!(areaOf(part, measures) > 0) && !waiting.includes(visit.id)) waiting.push(visit.id);
        }
        if (next !== before) {
          // Las medidas de ese ambiente cambiaron y quedan cantidades sin revisar: guardar no puede quitar el aviso.
          const unseen = changed && !byArea && needsReview(before.selection, known ? carried(selection, next) : next.selection, known, measures);
          const result = await api('/rest/v1/rpc/save_room_configuration_draft', {
            p_owner_id: owner,
            p_room_id: visit.id,
            p_expected_revision: config?.revision ?? 0,
            p_source_revision: visit.revision,
            p_snapshot: {
              photo_key: null,
              photo_asset_id: null,
              ...config?.snapshot,
              ...(unseen ? { review_quantities: true } : {}),
              ...(sides(measures) ? { measures } : {}),
              selection: next.selection,
              finishes: compact(next.finishes),
              project_revision: project.revision,
              city: project.city,
              execution_date: project.execution_date,
            },
          });
          // Un ambiente borrado mientras tanto ya no necesita nada. Si cambió, se vuelve a leer.
          if (result.status === 'not_found') return true;
          if (!['saved', 'replayed'].includes(result.status)) return false;
        }
        if (next !== before || !fillOnly) done[visit.id] = roomChoices(next);
        return true;
      }));
      if (results.every(Boolean)) return { rooms: done, waiting };
    }
    throw new RoomError(503, 'ROOM_SHARE_PENDING');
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
    /** Completa el piso y las paredes de los ambientes que se crearon o se midieron después de elegirlos. */
    async sync(owner: string, input: unknown): Promise<Spread> {
      const { project_id: project, skip = [] } = (input ?? {}) as { project_id?: unknown; skip?: unknown };
      if (!uuid(owner) || !uuid(project) || !Array.isArray(skip) || skip.length > 500 || !skip.every(uuid)) {
        throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
      }
      return spread(owner, project, skip, projectChoices, true);
    },
    /** `alone`: solo lo guardado en ese ambiente, para listados que no van a editarlo. */
    async get(owner: string, room: string, alone = false) {
      if (!uuid(owner) || !uuid(room)) throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
      const [rows, shared] = await Promise.all([
        api(`/rest/v1/room_configuration_drafts?room_id=eq.${room}&owner_id=eq.${owner}&select=*&limit=1`),
        alone ? null : sharedFor(owner, room),
      ]);
      const record = rows[0] ?? null;
      if (record && !alone) await addCategories([record]);
      const key = record?.snapshot?.photo_key;
      const render = await chosenRender(owner, room, record?.snapshot);
      if (key && !photoPath(key, owner, room)) {
        return { record: { ...record, snapshot: { ...record.snapshot, photo_key: null } }, photo_url: null, shared, ...render };
      }
      return { record, photo_url: key ? await sign(key) : null, shared, ...render };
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

      const publishedById = new Map<string, { id: string; sku: string; name: string; category?: string }>();
      if (canonicalIds.length) {
        const rows = await api(
          `/rest/v1/catalog_products?status=eq.published&id=in.(${canonicalIds.join(',')})&select=id,sku,name,category`,
        );
        for (const p of rows) publishedById.set(p.id, p);
      }

      const stagingByKey = new Map<string, { sku: string; name: string; category?: string }>();
      if (stagingIds.length) {
        // Legacy staging references remain supported during migration, never as tariff authority.
        for (const p of await stagingRows(stagingIds, 'product_data')) {
          stagingByKey.set(`${p.batch_id}:${p.source_row}`, {
            sku: p.product_data.ID_Producto,
            name: p.product_data.Nombre_Comercial,
            category: p.product_data.Categoria,
          });
        }
      }

      // La categoría dice si un producto reviste el piso o las paredes, que son del proyecto, o solo está puesto ahí.
      const selection: RoomSelection[] = input.selection.map(({ category: _, ...s }) => {
        if (uuid(s.product_id)) {
          const p = publishedById.get(s.product_id);
          if (!p) throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
          return { ...s, sku: p.sku, name: p.name, ...(p.category ? { category: p.category } : {}), approval: 'approved' };
        }
        const p = stagingByKey.get(s.product_id);
        if (!p) throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
        return { ...s, sku: p.sku, name: p.name, ...(p.category ? { category: p.category } : {}), approval: 'pending_review' };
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

      const visits = await api(`/rest/v1/project_visits?id=eq.${room}&owner_id=eq.${owner}&select=${roomFields}&limit=1`);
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
      let finishes = normalizeFinishes(input.finishes);
      let renderId = input.render_id ?? null;
      const oldTab = { wall: !!input.finishes && !('wall' in input.finishes), render: !('render_id' in input),
        origin: !!input.finishes && !('floor_from' in input.finishes) };
      if (oldTab.wall || oldTab.render || oldTab.origin) {
        // Una pestaña abierta antes de existir estas opciones no las conoce: se conserva lo guardado.
        const before = await saved(owner, room);
        const kept = normalizeFinishes(before?.finishes);
        if (oldTab.wall) finishes.wall = kept.wall;
        if (oldTab.origin) Object.assign(finishes, { floor_from: kept.floor_from, wall_from: kept.wall_from });
        if (oldTab.render) renderId = uuid(before?.render_id) ? before.render_id : null;
      }
      if (!oldTab.render && renderId && !(await renderOf(owner, room, renderId))) {
        throw new RoomError(400, 'INVALID_ROOM_CONFIGURATION');
      }
      // Una pestaña abierta antes de que la cocina tuviera sus paredes las envía para todos: se quedan en su ambiente.
      const roles = roomRoles(visits[0].space), shared = (input.share ?? []).filter((part) => roles?.[part] === 'common');
      for (const part of input.share ?? []) if (roles?.[part] === 'flexible') finishes = withOrigin(finishes, part, 'room');
      const result = await api('/rest/v1/rpc/save_room_configuration_draft', {
        p_owner_id: owner,
        p_room_id: room,
        p_expected_revision: input.expected_revision,
        p_source_revision: input.source_revision,
        p_snapshot: {
          photo_key: input.photo_key,
          photo_asset_id: photoAssetId,
          selection,
          finishes: compact(finishes),
          ...(renderId ? { render_id: renderId } : {}),
          ...(input.review_quantities ? { review_quantities: true } : {}),
          ...(sides(input.measures) ? { measures: input.measures } : {}),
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
      // Lo de este ambiente ya quedó guardado: si falla el reparto, el reintento llega aquí de nuevo y lo completa.
      const share = shared.length
        ? { spread: await spread(owner, visits[0].project_id, [room], () =>
            Object.fromEntries(shared.map((part) => [part, sharedChoice({ selection, finishes }, part)]))) } : {};
      return { ...result, photo_asset_id: photoAssetId, photo_url: input.photo_key ? await sign(input.photo_key) : null, ...share };
    },
  };
}
