import { createHash } from 'node:crypto';

export type EditImage = { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' };
export type ImageUsage = {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { image_tokens?: number; text_tokens?: number };
};
export type RenderProvider = (input: {
  images: EditImage[];
  prompt: string;
  ownerId: string;
  size: string;
}) => Promise<{ bytes: Uint8Array; usage: ImageUsage | null }>;

/** `charged` indica si OpenAI pudo cobrar el intento aunque no haya imagen. */
export class RenderProviderError extends Error {
  code: string;
  charged: boolean;
  constructor(code: string, charged: boolean) {
    super(code);
    this.code = code;
    this.charged = charged;
  }
}

// Dólares por millón de tokens, que equivale a millonésimas de dólar por token.
const RATES = { text: 5, image: 8, output: 30 };
export function usageCostMicros(usage: ImageUsage | null): number | null {
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const input = count(usage?.input_tokens);
  const output = count(usage?.output_tokens);
  if (input === null || output === null) return null;
  // Sin desglose se cobra todo como imagen, la tarifa de entrada más alta.
  const text = Math.min(count(usage?.input_tokens_details?.text_tokens) ?? 0, input);
  return Math.ceil(text * RATES.text + (input - text) * RATES.image + output * RATES.output);
}

/** Tamaño de salida con la proporción de la foto: cerca de 1,5 MP y múltiplos de 16. */
export function renderSize(width: number, height: number): string {
  const ratio = Math.min(3, Math.max(1 / 3, width / height));
  const side = (v: number) => Math.round(v / 16) * 16;
  const area = 1536 * 1024;
  let w = side(Math.sqrt(area * ratio));
  let h = side(Math.sqrt(area / ratio));
  // El redondeo no puede sacar la imagen del rango 1:3 a 3:1.
  if (w > h * 3) w = h * 3;
  if (h > w * 3) h = w * 3;
  return `${w}x${h}`;
}

function rejection(status: number, code: string) {
  if (status === 401) return new RenderProviderError('RENDER_KEY_REJECTED', false);
  if (/quota|billing/.test(code)) return new RenderProviderError('RENDER_NO_CREDIT', false);
  if (status === 403 || status === 404) return new RenderProviderError('RENDER_MODEL_FORBIDDEN', false);
  if (status === 429) return new RenderProviderError('RENDER_PROVIDER_BUSY', false);
  // El filtro puede actuar sobre la imagen ya generada, así que se cuenta como cobrada.
  if (/moderation/.test(code)) return new RenderProviderError('RENDER_BLOCKED', true);
  if (status < 500) return new RenderProviderError('RENDER_REJECTED', false);
  return new RenderProviderError('RENDER_PROVIDER_FAILED', true);
}

/** Una sola llamada, sin reintentos: cada intento puede costar dinero. */
export function openaiRenderProvider(
  apiKey: string,
  options: { model: string; quality: string; fetcher?: typeof fetch; timeoutMs?: number },
): RenderProvider {
  return async ({ images, prompt, ownerId, size }) => {
    const form = new FormData();
    form.set('model', options.model);
    form.set('prompt', prompt);
    form.set('quality', options.quality);
    form.set('size', size);
    form.set('n', '1');
    form.set('output_format', 'jpeg');
    form.set('safety_identifier', createHash('sha256').update(ownerId).digest('hex'));
    images.forEach((image, i) => {
      const extension = image.mimeType === 'image/png' ? 'png' : 'jpg';
      form.append('image[]', new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }), `image-${i + 1}.${extension}`);
    });
    let response: Response;
    let body: any;
    try {
      response = await (options.fetcher ?? fetch)('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(options.timeoutMs ?? 220_000),
      });
      body = await response.json().catch(() => null);
    } catch {
      throw new RenderProviderError('RENDER_TIMEOUT', true);
    }
    if (!response.ok) {
      const code = String(body?.error?.code ?? body?.error?.type ?? '');
      // Solo códigos: el mensaje del proveedor puede repetir parte de la clave.
      console.error(JSON.stringify({ event: 'render_provider_error', status: response.status, code: code.slice(0, 80) }));
      throw rejection(response.status, code);
    }
    const encoded = body?.data?.[0]?.b64_json;
    if (typeof encoded !== 'string' || !encoded) throw new RenderProviderError('RENDER_PROVIDER_FAILED', true);
    return { bytes: new Uint8Array(Buffer.from(encoded, 'base64')), usage: body.usage ?? null };
  };
}
