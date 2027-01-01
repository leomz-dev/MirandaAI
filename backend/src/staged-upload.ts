import { uuid } from './domain.ts';

const UPLOADS = 'room-draft-photos', MAX_BYTES = 12582912;
type Send = (path: string, init?: RequestInit) => Promise<Response>;

/** Imagen que el navegador sube a una carpeta provisional y el servidor recoge, comprueba y limpia. */
export function stagedUploads(origin: string, folder: string, send: Send, fail: () => Error, unavailable: () => Error) {
  const idOf = (actor: string, key: unknown) => {
    const [, id, type] = new RegExp(`^${folder}/${actor}/([0-9a-f-]{36})\\.(jpg|png)$`).exec(typeof key === 'string' ? key : '') ?? [];
    if (!id) throw fail();
    return { id, type };
  };
  return {
    idOf: (actor: string, key: unknown) => idOf(actor, key).id,
    /** Permiso para subir una imagen, y solo esa. */
    async prepare(actor: string, input: unknown) {
      const { mime_type, size_bytes } = (input ?? {}) as { mime_type?: unknown; size_bytes?: unknown };
      if (!uuid(actor) || !['image/jpeg', 'image/png'].includes(String(mime_type)) || !Number.isInteger(size_bytes) ||
          (size_bytes as number) < 1 || (size_bytes as number) > MAX_BYTES) throw fail();
      const key = `${folder}/${actor}/${crypto.randomUUID()}.${mime_type === 'image/png' ? 'png' : 'jpg'}`;
      const r = await send(`/storage/v1/object/upload/sign/${UPLOADS}/${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!r.ok) throw unavailable();
      return { photo_key: key, upload_url: `${origin}/storage/v1${(await r.json()).url}` };
    },
    /** Lo subido, si de verdad es una imagen; nulo si ya no está. */
    async read(actor: string, key: unknown) {
      const { type } = idOf(actor, key);
      const r = await send(`/storage/v1/object/authenticated/${UPLOADS}/${key}`);
      if (!r.ok) return null;
      if (Number(r.headers.get('content-length')) > MAX_BYTES) throw fail();
      const bytes = new Uint8Array(await r.arrayBuffer());
      const signature = type === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
      if (!signature.every((v, i) => bytes[i] === v)) throw fail();
      return bytes;
    },
    discard: async (key: unknown) => { await send(`/storage/v1/object/${UPLOADS}/${key}`, { method: 'DELETE' }).catch(() => {}); },
  };
}
