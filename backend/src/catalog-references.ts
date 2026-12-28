import { createHash } from 'node:crypto';
import { uuid } from './domain.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { AdminError } from './admin.ts';
import { publishablePrices, type CatalogPriceDraft } from './catalog-editor.ts';
import { roomHeadings } from './catalog-taxonomy.ts';
import { surfaceOf } from './general-prices.ts';
import { catalogPhoto } from './image-processing.ts';

export type ReferenceDetails = {
  sku: string; name: string; category: string; material: string; finish: string; dimensions: string;
  /** Ambientes donde se ofrece, o solo «Todos». */
  spaces: string[];
};
/** Referencia del catálogo en revisión, igual para todo el equipo. */
export type CatalogReference = {
  id: string; version: string; created: boolean; archived: boolean;
  /** Ambientes de proyectos que la tienen elegida. */
  rooms: number;
  details: ReferenceDetails; prices: CatalogPriceDraft[]; images: { url: string | null }[];
};

const UPLOADS = 'room-draft-photos', CATALOG = 'catalog-reference-staging', MAX_PHOTO = 12582912;
const texts = ['sku', 'name', 'category', 'material', 'finish', 'dimensions'] as const;

/** Deja la ficha como se guarda, o nulo si no vale. */
export function referenceDetails(value: unknown): ReferenceDetails | null {
  if (!value || typeof value !== 'object') return null;
  const d = value as Record<string, unknown>;
  if (texts.some(key => typeof d[key] !== 'string' || (d[key] as string).length > 500)) return null;
  const clean = Object.fromEntries(texts.map(key => [key, (d[key] as string).trim()])) as Omit<ReferenceDetails, 'spaces'>;
  const spaces = d.spaces as string[];
  const listed = Array.isArray(spaces) && spaces.length > 0 && new Set(spaces).size === spaces.length &&
    (spaces.every(space => roomHeadings.some(room => room === space)) || (spaces.length === 1 && spaces[0] === 'Todos'));
  if (!clean.name || !clean.category || !/^[A-Z0-9][A-Z0-9._-]{0,39}$/i.test(clean.sku) || !listed) return null;
  return { ...clean, sku: clean.sku.toUpperCase(), spaces: [...spaces] };
}

const refusals: Record<string, [number, string]> = {
  forbidden: [403, 'ADMIN_REQUIRED'], not_found: [404, 'REFERENCE_NOT_FOUND'], archived: [409, 'REFERENCE_ARCHIVED'],
  version_conflict: [409, 'REFERENCE_CONFLICT'], sku_exists: [409, 'REFERENCE_CODE_CONFLICT'],
  invalid_reference: [400, 'INVALID_CATALOG_EDIT'], invalid_price: [400, 'INVALID_CATALOG_EDIT'], price_overlap: [400, 'INVALID_CATALOG_EDIT'],
};

export function catalogReferenceService(origin: string, secret: string, allowedOrigin?: string) {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) throw new AdminError(503, 'ADMIN_NOT_CONFIGURED');
  const send = (path: string, init: RequestInit = {}) => fetch(origin + path, {
    cache: 'no-store', signal: AbortSignal.timeout(20000), ...init, headers: { apikey: secret, ...init.headers },
  });
  async function api(path: string, body?: unknown) {
    const r = await send(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    return r.json();
  }
  const invalid = () => new AdminError(400, 'INVALID_CATALOG_EDIT');
  const badPhoto = () => new AdminError(400, 'INVALID_REFERENCE_PHOTO');

  function rowOf(actor: string, id: unknown) {
    const [, batch, row] = /^([0-9a-f-]{36}):([1-9]\d{0,3})$/i.exec(typeof id === 'string' ? id : '') ?? [];
    if (!uuid(actor) || !uuid(batch)) throw invalid();
    return { p_actor_id: actor, p_batch_id: batch, p_source_row: Number(row) };
  }
  async function call(action: string, input: object): Promise<CatalogReference> {
    const { status, images, ...reference } = await api(`/rest/v1/rpc/${action}`, input);
    if (status !== 'ok') throw new AdminError(...refusals[status] ?? [503, 'ADMIN_BACKEND_UNAVAILABLE']);
    // La referencia ya está guardada: sin firma se ve sin foto, no como un error.
    const signed: { path: string; signedURL?: string }[] = images.length
      ? await api(`/storage/v1/object/sign/${CATALOG}`, { paths: images, expiresIn: 600 }).catch(() => []) : [];
    const urls = new Map(signed.filter(s => s.signedURL).map(s => [s.path, `${origin}/storage/v1${s.signedURL}`]));
    return { ...reference, images: images.map((key: string) => ({ url: urls.get(key) ?? null })) };
  }

  /** Pasa la foto subida al catálogo, limpia y en JPG. */
  async function keepPhoto(actor: string, key: unknown) {
    const [, id, type] = new RegExp(`^catalog/${actor}/([0-9a-f-]{36})\\.(jpg|png)$`).exec(typeof key === 'string' ? key : '') ?? [];
    if (!id) throw badPhoto();
    const filename = `${id}.jpg`, storage_key = `app/${filename}`;
    // Si la primera respuesta se perdió, la foto ya está en el catálogo y la subida pudo borrarse.
    const [known] = await api('/rest/v1/catalog_image_import_staging?' + new URLSearchParams({ storage_key: `eq.${storage_key}`, select: 'sha256,size_bytes', limit: '1' }));
    if (known) return { filename, storage_key, ...known };
    const r = await send(`/storage/v1/object/authenticated/${UPLOADS}/${key}`);
    if (!r.ok || Number(r.headers.get('content-length')) > MAX_PHOTO) throw badPhoto();
    const bytes = new Uint8Array(await r.arrayBuffer());
    const signature = type === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
    if (!signature.every((v, i) => bytes[i] === v)) throw badPhoto();
    const image = await catalogPhoto(bytes).catch(() => { throw badPhoto(); });
    const stored = await send(`/storage/v1/object/${CATALOG}/${storage_key}`, {
      method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: new Uint8Array(image),
    });
    if (!stored.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    return { filename, storage_key, sha256: createHash('sha256').update(image).digest('hex'), size_bytes: image.length };
  }

  return {
    /** Códigos en uso, con su categoría: también los de las eliminadas, que pueden recuperarse. */
    async form(): Promise<{ codes: { sku: string; category: string }[] }> {
      const codes: { sku: string; category: string }[] = [];
      for (let offset = 0; ; offset += 1000) {
        const rows: { sku: string | null; category: string | null }[] = await api('/rest/v1/catalog_import_staging?' +
          `select=sku:product_data->>ID_Producto,category:product_data->>Categoria&order=batch_id,source_row&limit=1000&offset=${offset}`);
        codes.push(...rows.map(r => ({ sku: (r.sku ?? '').trim(), category: (r.category ?? '').trim() })));
        if (rows.length < 1000) return { codes };
      }
    },
    get: async (actor: string, id: unknown) => call('get_catalog_reference', rowOf(actor, id)),
    async upload(actor: string, input: unknown) {
      const { mime_type, size_bytes } = (input ?? {}) as { mime_type?: unknown; size_bytes?: unknown };
      if (!uuid(actor) || !['image/jpeg', 'image/png'].includes(String(mime_type)) || !Number.isInteger(size_bytes) ||
          (size_bytes as number) < 1 || (size_bytes as number) > MAX_PHOTO) throw badPhoto();
      const key = `catalog/${actor}/${crypto.randomUUID()}.${mime_type === 'image/png' ? 'png' : 'jpg'}`;
      const signed = await api(`/storage/v1/object/upload/sign/${UPLOADS}/${key}`, {});
      return { photo_key: key, upload_url: `${origin}/storage/v1${signed.url}` };
    },
    /** Con `id` corrige una creada en la aplicación; sin él crea una. `request_id` evita crearla dos veces al reintentar. */
    async save(actor: string, input: unknown) {
      const { id, request_id, expected_version, details: raw, prices, photo_key } = (input ?? {}) as Record<string, unknown>;
      const details = referenceDetails(raw);
      if (!uuid(actor) || !details || !publishablePrices(prices)) throw invalid();
      if (id === undefined ? !uuid(request_id) : typeof expected_version !== 'string') throw invalid();
      const target = id === undefined ? { p_actor_id: actor, p_request_id: request_id } : { ...rowOf(actor, id), p_expected_version: expected_version };
      const photo = photo_key === undefined || photo_key === null ? null : await keepPhoto(actor, photo_key);
      const saved = await call(id === undefined ? 'create_catalog_reference' : 'update_catalog_reference', { ...target,
        // El render cambia una superficie de otra forma que un mueble.
        p_details: { ...details, surface: surfaceOf(details.category, { name: details.name, target: '' }) !== null },
        p_photo: photo, p_prices: prices });
      if (photo) await send(`/storage/v1/object/${UPLOADS}/${photo_key}`, { method: 'DELETE' }).catch(() => {});
      return saved;
    },
    /** Eliminar no borra: deja de ofrecerse y se puede recuperar. */
    async setArchived(actor: string, id: unknown, archived: unknown) {
      if (typeof archived !== 'boolean') throw invalid();
      return call('set_catalog_reference_archived', { ...rowOf(actor, id), p_archived: archived });
    },
  };
}
