import sharp from 'sharp';
import { uuid } from './domain.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { sanitizeImage } from './image-processing.ts';
import { RoomError, type RoomSelection } from './room-configuration.ts';
import { chosenFinishes, normalizeFinishes, shownWork, type CeilingOption, type RoomFinishes } from './project-scope.ts';
import {
  RenderProviderError, renderSize, usageCostMicros,
  type EditImage, type ImageUsage, type RenderProvider,
} from './openai-images.ts';

/** Parte de una foto del espacio o de una vista en obra gris levantada del plano: una de las dos. */
export type RenderRequest = { photo_key?: string; view_id?: string; configuration_revision: number; instructions: string };
type SavedSelection = RoomSelection & { sku?: string; name?: string };
export type RenderProduct = {
  /** Referencia exacta: dos acabados del mismo modelo se llaman igual. */
  product_id?: string;
  name: string;
  target: string;
  /** Unidades cuando el producto se cuenta; los metros cuadrados no describen la imagen. */
  units: number | null;
  /** Metros cuadrados elegidos; solo se mencionan cuando un enchape cubre parte de los muros. */
  area?: number | null;
  surface: boolean;
  details: string;
  photo: string | null;
  photo_bucket: string;
  /** La misma foto ilustra varios colores: vale para la forma, no para el acabado. */
  design_only: boolean;
};
export type RenderRoom = { name: string; space?: string | null; width?: string | null; length?: string | null; wall_height?: string | null };

const PHOTOS = 'room-draft-photos';
const VIEWS = 'builder-views';
const RENDERS = 'room-renders';
const CATALOG = 'catalog-reference-staging';
/** Cada foto de producto se cobra como entrada (unos 0,008 USD): alcanza para un baño completo; el resto va descrito. */
export const MAX_PRODUCT_PHOTOS = 6;
const STALE_MS = 6 * 60 * 1000;

export const isRoomPhoto = (key: unknown, owner: string, room: string): key is string =>
  typeof key === 'string' && new RegExp(`^${owner}/${room}/[0-9a-f-]{36}\\.(jpg|png)$`).test(key);

export function validRenderRequest(value: unknown): value is RenderRequest {
  if (!value || typeof value !== 'object') return false;
  const v = value as RenderRequest;
  return (v.view_id === undefined ? typeof v.photo_key === 'string' : uuid(v.view_id) && v.photo_key === undefined) &&
    Number.isSafeInteger(v.configuration_revision) &&
    v.configuration_revision > 0 && typeof v.instructions === 'string' && v.instructions.length <= 2000;
}

const ceilings: Record<Exclude<CeilingOption, 'sin_intervencion'>, string> = {
  estuco: 'smooth stucco ceiling, painted matte white',
  drywall_liso: 'flat, seamless drywall ceiling, painted matte white',
  drywall_perimetral: 'drywall ceiling with a dropped perimeter band around the room, painted matte white',
};

/** `fromPlan`: la imagen de partida es una vista en obra gris hecha con el plano, no una foto. */
export function renderPrompt(room: RenderRoom, products: RenderProduct[], finishes: RoomFinishes, instructions: string, fromPlan = false) {
  const positive = (v?: string | null) => (Number(v) > 0 ? Number(v) : null);
  const size = [['wide', room.width], ['long', room.length], ['high', room.wall_height]]
    .flatMap(([label, v]) => (positive(v) ? [`${positive(v)} m ${label}`] : [])).join(', ');
  const [width, length, height] = [room.width, room.length, room.wall_height].map(positive);
  const wallArea = width && length && height ? Number((2 * (width + length) * height).toFixed(1)) : null;
  const painted = (p: RenderProduct) => /pintura/i.test(p.name);
  const wallTile = (p: RenderProduct) => /pared|muro|enchape/i.test(p.target) && !painted(p);
  let image = 1;
  const items = products.map((p) => {
    const partial = finishes.wall && wallTile(p) && p.area && wallArea && p.area < wallArea;
    const facts = [p.units && p.units > 1 ? `${p.units} units` : '', partial ? `covers only about ${p.area} of the ${wallArea} m² of wall` : '', p.details, !p.photo ? '' : p.design_only
      ? `design and shape shown in image ${++image}, but use the color and finish described here instead of the ones in that image`
      : `exact appearance shown in image ${++image}`]
      .filter(Boolean).join('. ');
    return `- ${p.target}: ${p.name}${facts ? `. ${facts}` : ''}`;
  });
  if (finishes.ceiling && finishes.ceiling !== 'sin_intervencion') items.push(`- Cielo raso (ceiling): ${ceilings[finishes.ceiling]}`);
  if (finishes.tile_height && products.some(wallTile)) {
    items.push(`- Wall tile reaches ${finishes.tile_height} m from the floor; above it the wall is smooth${finishes.wall ? '' : ' and painted white'}`);
  }
  if (finishes.wall === 'estucado_liso') {
    items.push(`- Paredes (walls): smooth, flat stucco without texture or joints, ${products.some(painted) ? 'in the color of the listed paint' : 'painted matte white'}, on every wall area not covered by a listed tile`);
  }
  return [
    fromPlan
      ? 'Image 1 is a plain computer-generated view of an unfinished apartment room, built to scale from its floor plan, with bare concrete surfaces and simple stand-in fixtures. Turn it into a photorealistic photograph of the same room with the work in the list finished.'
      : 'Image 1 is a real photograph of a room that is going to be renovated. Edit it into a photorealistic picture of the same room with the renovation finished.',
    `Room: ${[room.space, room.name].filter(Boolean).join(' - ')}${size ? ` (${size})` : ''}.`,
    'Apply every item in this list, each one only where it belongs. Names are in Spanish:',
    ...items,
    'Rules:',
    '- Keep the camera position, framing, perspective, room shape, walls, doors, windows, columns and the direction of natural light exactly as in image 1.',
    '- Every window, door, opening and ventilation grille of image 1 stays visible and uncovered, with the same size and place. Never put tile, wall or furniture over one: stop the tile around its frame, and shorten, split or leave out the part of a cabinet that would overlap it.',
    '- Match the shape, color, lightness, texture, pattern and finish of the product reference images, unless the item says otherwise. A dark material must stay as dark as in its reference and a light one as light, even under bright daylight. Use only the product from them, never their background or other objects.',
    '- Lay tiles and planks at their real size in proportion to the room, with straight joints that follow the perspective.',
    '- Replace an existing fixture with the listed one in the same place. If the room has none, put it where it would normally be installed.',
    ...(fromPlan ? [
      '- Surfaces that are not listed stay as raw concrete, with the texture and light of a real photograph. Windows, doors, railings, counter, sink, laundry tub, toilet, washbasin and shower that are not listed become plain, standard, realistic ones with the same place and size. Through the windows show only sky and soft daylight. Never cut a new window, doorway or opening into a wall that image 1 shows solid; a listed door or window goes in an opening that image 1 already shows. Do not add furniture, decoration, people, text, logos or watermarks.',
    ] : ['- Leave everything that is not listed as it is in image 1. Showers, taps, valves, drains, mirrors, appliances, lamps, switches and sockets that are not listed keep their model, color and place, even if they do not match the new products. Do not add furniture, decoration, people, text, logos or watermarks.']),
    ...(instructions.trim() ? ['Additional indications from the advisor, in Spanish. They can adjust the result but not the camera or the room shape:', instructions.trim()] : []),
  ].join('\n');
}

export type RoomRenderOptions = {
  origin: string;
  secret: string;
  allowedOrigin?: string;
  /** Sin proveedor (falta la clave) se consultan los renders pero no se generan. */
  provider?: RenderProvider;
  model: string;
  budgetMicros: number;
  reserveMicros: number;
  /** Fotos aprobadas de productos publicados. */
  assetsBucket?: string;
  /** Continúa el trabajo después de responder. */
  defer: (task: () => Promise<void>) => void;
};

export function roomRenderService(options: RoomRenderOptions) {
  const { origin, secret, provider } = options;
  if (!isAllowedSupabaseOrigin(origin, options.allowedOrigin) || !secret.startsWith('sb_secret_')) {
    throw new RoomError(503, 'RENDER_NOT_CONFIGURED');
  }
  async function api(path: string, body?: unknown) {
    const r = await fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: secret, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new RoomError(503, 'RENDER_STORAGE_UNAVAILABLE');
    return r.json();
  }
  async function retry<T>(task: () => Promise<T>): Promise<T> {
    try { return await task(); } catch { return task(); }
  }
  /** Descargar no cuesta: se repite una vez si falla la conexión. */
  const download = (bucket: string, key: string) => retry(async () => {
    const r = await fetch(`${origin}/storage/v1/object/authenticated/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`, {
      headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new RenderProviderError('RENDER_STORAGE_UNAVAILABLE', false);
    return new Uint8Array(await r.arrayBuffer());
  });
  async function signAll(bucket: string, keys: string[]) {
    if (!keys.length) return new Map<string, string>();
    const signed = await api(`/storage/v1/object/sign/${bucket}`, { paths: [...new Set(keys)], expiresIn: 3600 });
    return new Map<string, string>(signed.filter((s: any) => s.signedURL).map((s: any) => [s.path, `${origin}/storage/v1${s.signedURL}`]));
  }

  async function loadProducts(selection: SavedSelection[]): Promise<RenderProduct[]> {
    const published = selection.map((s) => s.product_id).filter(uuid);
    const staged: string[] = selection.map((s) => s.product_id).filter((id) => !uuid(id));
    const [canonical, staging, assets] = await Promise.all([
      published.length
        ? api(`/rest/v1/catalog_products?id=in.(${published.join(',')})&select=id,category,description,material,finish,dimensions`) : [],
      staged.length
        ? api('/rest/v1/catalog_import_staging?' + new URLSearchParams({
            select: 'batch_id,source_row,product_data',
            or: `(${staged.map((id) => { const [batch, row] = id.split(':'); return `and(batch_id.eq.${batch},source_row.eq.${row})`; }).join(',')})`,
          })) : [],
      published.length
        ? api(`/rest/v1/image_assets?product_id=in.(${published.join(',')})&role=eq.product_reference&status=eq.approved&select=product_id,storage_key&order=created_at.asc,id.asc`) : [],
    ]);
    const files = [...new Set<string>(staging.map((s: any) => s.product_data?.Archivo_Foto).filter(Boolean))];
    const images = files.length
      ? await api('/rest/v1/catalog_image_import_staging?' + new URLSearchParams({
          select: 'source_filename,storage_key,match_status,duplicate_content',
          source_filename: `in.(${files.map((f) => JSON.stringify(f)).join(',')})`,
        })) : [];
    const byId = new Map<string, any>(canonical.map((p: any) => [p.id, p]));
    const byRow = new Map<string, any>(staging.map((p: any) => [`${p.batch_id}:${p.source_row}`, p.product_data ?? {}]));
    const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
    return selection.map((s) => {
      const d = byRow.get(s.product_id);
      const p = byId.get(s.product_id);
      // Una foto dudosa podría mostrar otro producto: se usa solo la descripción.
      const matches = d ? images.filter((i: any) => i.source_filename === d.Archivo_Foto) : [];
      const photo = matches.length === 1 && matches[0].match_status === 'matched'
        ? matches[0] : null;
      const asset = assets.find((a: any) => a.product_id === s.product_id);
      const facts = d
        ? [['Material', d.Material], ['Finish', d.Acabado_Color], ['Size in cm', d.Medidas_cm], ['Look', d.Descripcion_Visual_IA]]
        : [['Category', p?.category], ['Material', p?.material], ['Finish', p?.finish], ['Size', p?.dimensions], ['Description', p?.description]];
      return {
        product_id: s.product_id,
        name: s.name || text(d?.Nombre_Comercial),
        target: s.target,
        units: s.unit === 'unit' ? Number(s.quantity) : null,
        area: s.unit === 'm2' ? Number(s.quantity) : null,
        surface: d ? text(d.Accion_IA) === 'Reemplazar_Superficie' : /piso|muro|pared/i.test(p?.category ?? s.target),
        details: facts.flatMap(([label, v]) => (text(v) ? [`${label}: ${text(v)}`] : [])).join('; '),
        photo: photo?.storage_key ?? asset?.storage_key ?? null,
        photo_bucket: asset ? options.assetsBucket || CATALOG : CATALOG,
        design_only: !!photo?.duplicate_content,
      };
    });
  }

  /** La vista tiene que ser de esta misma zona, en el metraje del proyecto y con su plano vigente. */
  async function planView(owner: string, project: string, zone: string, id: string): Promise<string> {
    const [projects, views] = await Promise.all([
      api(`/rest/v1/projects?id=eq.${project}&owner_id=eq.${owner}&select=builder_unit_id&limit=1`),
      api(`/rest/v1/builder_plan_views?id=eq.${id}&select=unit_id,zone_label,plan_path,storage_key&limit=1`),
    ]);
    const view = views[0];
    const same = (v: unknown) => String(v ?? '').trim().toLocaleLowerCase('es');
    if (!view || view.unit_id !== projects[0]?.builder_unit_id || same(view.zone_label) !== same(zone)) {
      throw new RoomError(400, 'INVALID_PLAN_VIEW');
    }
    const units = await api(`/rest/v1/builder_project_units?id=eq.${view.unit_id}&select=plan_path&limit=1`);
    if (units[0]?.plan_path !== view.plan_path) throw new RoomError(400, 'INVALID_PLAN_VIEW');
    return view.storage_key;
  }

  async function generate(id: string, owner: string, room: string, request: any) {
    let cost = 0;
    let usage: ImageUsage | null = null;
    const finish = (key: string | null, error: string | null) => retry(() =>
      api('/rest/v1/rpc/finish_room_render', {
        p_id: id, p_storage_key: key, p_error_code: error, p_usage: usage, p_cost_micros: cost,
      }));
    try {
      const original = await download(request.view_key ? VIEWS : PHOTOS, request.view_key ?? request.photo_key).catch(() => {
        throw new RenderProviderError('RENDER_STORAGE_UNAVAILABLE', false);
      });
      let base: Buffer;
      try {
        // Se reduce y se le quitan los metadatos (ubicación, equipo) antes de enviarla.
        base = await sharp(await sanitizeImage(original, 'image/jpeg'))
          .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
      } catch { throw new RenderProviderError(request.view_key ? 'PLAN_VIEW_UNREADABLE' : 'INVALID_ROOM_PHOTO', false); }
      const { width, height } = await sharp(base).metadata();
      const chosen = [...(request.products as RenderProduct[]).keys()]
        .filter((i) => request.products[i].photo)
        .sort((a, b) => Number(request.products[b].surface) - Number(request.products[a].surface))
        .slice(0, MAX_PRODUCT_PHOTOS);
      const references = await Promise.all((request.products as RenderProduct[]).map(async (p, i) => {
        if (!chosen.includes(i)) return null;
        try {
          return await sharp(await download(p.photo_bucket, p.photo!), { limitInputPixels: 40_000_000 }).rotate()
            .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
            .flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
        } catch { return null; } // Sin foto queda la descripción del catálogo.
      }));
      const products = (request.products as RenderProduct[]).map((p, i) => ({ ...p, photo: references[i] ? p.photo : null }));
      const images: EditImage[] = [base, ...references.flatMap((r) => (r ? [r] : []))].map((bytes) => ({ bytes, mimeType: 'image/jpeg' }));

      // Desde aquí el intento puede cobrarse: hasta conocer el costo vale la reserva.
      cost = options.reserveMicros;
      const result = await provider!({
        images, ownerId: owner, size: renderSize(width!, height!),
        prompt: renderPrompt(request.room, products, normalizeFinishes(request.finishes), request.instructions, !!request.view_key),
      });
      usage = result.usage;
      cost = usageCostMicros(usage) ?? options.reserveMicros;
      let output: Buffer;
      try { output = await sanitizeImage(result.bytes, 'image/jpeg'); }
      catch { throw new RenderProviderError('RENDER_PROVIDER_FAILED', true); }
      const key = `${owner}/${room}/${id}.jpg`;
      await retry(async () => {
        const stored = await fetch(`${origin}/storage/v1/object/${RENDERS}/${key}`, {
          method: 'POST', headers: { apikey: secret, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
          body: new Uint8Array(output), cache: 'no-store', signal: AbortSignal.timeout(15000),
        });
        if (!stored.ok) throw new RenderProviderError('RENDER_STORAGE_UNAVAILABLE', true);
      });
      await finish(key, null);
    } catch (e) {
      if (e instanceof RenderProviderError && !e.charged) cost = 0;
      const code = e instanceof RenderProviderError ? e.code : 'RENDER_FAILED';
      console.error(JSON.stringify({ event: 'room_render_failed', render_id: id, code }));
      // Si tampoco se puede registrar, la fila vence a los 6 minutos con la reserva cobrada.
      await finish(null, code).catch(() => undefined);
    }
  }

  return {
    async list(owner: string, room: string, isAdmin: boolean) {
      if (!uuid(owner) || !uuid(room)) throw new RoomError(400, 'INVALID_RENDER_REQUEST');
      const [rows, spent] = await Promise.all([
        api(`/rest/v1/room_renders?room_id=eq.${room}&owner_id=eq.${owner}&select=id,status,error_code,storage_key,request,created_at&order=created_at.desc&limit=12`),
        api('/rest/v1/rpc/room_render_spend', {}),
      ]);
      const [renders, photos, views] = await Promise.all([
        signAll(RENDERS, rows.map((r: any) => r.storage_key).filter(Boolean)),
        signAll(PHOTOS, rows.map((r: any) => r.request.photo_key).filter((k: unknown) => isRoomPhoto(k, owner, room))),
        signAll(VIEWS, rows.map((r: any) => r.request.view_key).filter(Boolean)),
      ]);
      return {
        enabled: !!provider,
        budget_available: Number(spent) + options.reserveMicros <= options.budgetMicros,
        ...(isAdmin ? { budget: { spent_usd: Number(spent) / 1e6, limit_usd: options.budgetMicros / 1e6 } } : {}),
        items: rows.map((r: any) => {
          const stale = r.status === 'processing' && Date.now() - Date.parse(r.created_at) > STALE_MS;
          return {
            id: r.id,
            status: stale ? 'failed' : r.status,
            error: stale ? 'RENDER_TIMEOUT' : r.error_code,
            created_at: r.created_at,
            url: renders.get(r.storage_key) ?? null,
            photo_url: photos.get(r.request.photo_key) ?? views.get(r.request.view_key) ?? null,
            from_plan: !!r.request.view_key,
            products: (r.request.products ?? []).map((p: any) => `${p.target}: ${p.name}`),
            // Nulo en los primeros renders, que no guardaban la referencia de cada producto.
            work: (r.request.products ?? []).every((p: any) => p.product_id) ? shownWork(r.request.products ?? [], r.request.finishes) : null,
            wall: r.request.finishes?.wall ?? null,
            ceiling: r.request.finishes?.ceiling ?? null,
            instructions: r.request.instructions ?? '',
          };
        }),
      };
    },

    async start(owner: string, room: string, input: unknown, idempotencyKey: string) {
      if (!provider) throw new RoomError(503, 'RENDER_NOT_CONFIGURED');
      if (!uuid(owner) || !uuid(room) || !uuid(idempotencyKey) || !validRenderRequest(input)) {
        throw new RoomError(400, 'INVALID_RENDER_REQUEST');
      }
      if (!input.view_id && !isRoomPhoto(input.photo_key, owner, room)) throw new RoomError(400, 'INVALID_ROOM_PHOTO');
      const [visits, configurations] = await Promise.all([
        api(`/rest/v1/project_visits?id=eq.${room}&owner_id=eq.${owner}&select=name,space,width,length,wall_height,project_id&limit=1`),
        api(`/rest/v1/room_configuration_drafts?room_id=eq.${room}&owner_id=eq.${owner}&select=revision,snapshot&limit=1`),
      ]);
      if (!visits[0]) throw new RoomError(404, 'NOT_FOUND');
      if (configurations[0]?.revision !== input.configuration_revision) throw new RoomError(409, 'ROOM_REVISION_CONFLICT');
      const { project_id, ...visit } = visits[0];
      const base = input.view_id
        ? { view_id: input.view_id, view_key: await planView(owner, project_id, visit.name, input.view_id) }
        : { photo_key: input.photo_key };
      const snapshot = configurations[0].snapshot;
      const finishes = normalizeFinishes(snapshot.finishes);
      const selection: SavedSelection[] = snapshot.selection ?? [];
      if (!selection.length && !chosenFinishes(finishes).length) {
        throw new RoomError(422, 'RENDER_NO_SELECTION');
      }
      const request = {
        ...base,
        instructions: input.instructions,
        configuration_revision: input.configuration_revision,
        model: options.model,
        room: visit,
        finishes,
        products: await loadProducts(selection),
      };
      const reserved = await api('/rest/v1/rpc/reserve_room_render', {
        p_owner_id: owner, p_room_id: room, p_idempotency_key: idempotencyKey,
        p_configuration_revision: input.configuration_revision, p_request: request,
        p_reserved_micros: options.reserveMicros, p_budget_micros: options.budgetMicros,
      });
      if (reserved.status === 'reserved') {
        options.defer(() => generate(reserved.id, owner, room, request));
        return { id: reserved.id, status: 'processing' };
      }
      if (reserved.status === 'replayed') return { id: reserved.id, status: 'replayed' };
      const failures: Record<string, [number, string]> = {
        not_found: [404, 'NOT_FOUND'],
        revision_conflict: [409, 'ROOM_REVISION_CONFLICT'],
        busy: [409, 'RENDER_IN_PROGRESS'],
        budget_exhausted: [409, 'RENDER_BUDGET_EXHAUSTED'],
        idempotency_conflict: [409, 'RENDER_REQUEST_CONFLICT'],
      };
      const [status, code] = failures[reserved.status] ?? [400, 'INVALID_RENDER_REQUEST'];
      throw new RoomError(status, code);
    },
  };
}

/** Lee la configuración del entorno. Por defecto, el modelo y la calidad más económicos. */
export function roomRenderSettings(env: Record<string, string | undefined> = process.env) {
  const quality = ['low', 'medium', 'high'].includes(env.OPENAI_IMAGE_QUALITY ?? '') ? env.OPENAI_IMAGE_QUALITY! : 'low';
  const budget = Number(env.MIRANDA_RENDER_BUDGET_USD?.trim() || 9);
  return {
    apiKey: env.OPENAI_API_KEY?.trim() ?? '',
    model: env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2.5-flare',
    quality,
    // Un tope ilegible bloquea la generación en vez de dejarla sin límite.
    budgetMicros: Number.isFinite(budget) && budget > 0 ? Math.round(budget * 1e6) : 0,
    reserveMicros: { low: 150_000, medium: 250_000, high: 400_000 }[quality]!,
  };
}
