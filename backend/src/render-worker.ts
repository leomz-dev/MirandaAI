import { createHash } from 'node:crypto';
import { isAllowedSupabaseOrigin } from './config.ts';
import { sanitizeImage } from './image-processing.ts';
import type { RenderInput } from './domain.ts';

type Claimed = { job_id: string; owner_id: string; lease_token: string; snapshot: RenderInput };
type InputImage = { bytes: Uint8Array; mimeType: string; role: string };
export type ImageEditProvider = (input: { images: InputImage[]; prompt: string; ownerId: string; signal: AbortSignal }) => Promise<Uint8Array>;

export function openaiImageEditProvider(apiKey: string, model = 'gpt-image-2.6-flare'): ImageEditProvider {
  if (!apiKey) throw new Error('OPENAI_API_KEY_REQUIRED');
  return async ({ images, prompt, ownerId, signal }) => {
    if (!images.length || images.reduce((sum, image) => sum + image.bytes.length, 0) > 40_000_000) throw new Error('IMAGE_INPUT_TOO_LARGE');
    const form = new FormData();
    form.set('model', model);
    form.set('prompt', prompt);
    form.set('quality', 'low');
    form.set('output_format', 'png');
    form.set('size', '1024x1024');
    form.set('safety_identifier', createHash('sha256').update(ownerId).digest('hex'));
    images.forEach((image, i) => form.append('image[]', new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }), `reference-${i}.${image.mimeType === 'image/png' ? 'png' : 'jpg'}`));
    const response = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    });
    if (!response.ok) throw new Error(`OPENAI_IMAGE_EDIT_${response.status}`);
    const result = await response.json();
    const encoded = result.data?.[0]?.b64_json;
    if (typeof encoded !== 'string' || encoded.length > 24_000_000) throw new Error('OPENAI_INVALID_IMAGE');
    return Buffer.from(encoded, 'base64');
  };
}

export function renderWorker(origin: string, secret: string, provider: ImageEditProvider, allowedOrigin?: string) {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) throw new Error('RENDER_WORKER_NOT_CONFIGURED');
  async function rpc(name: string, body: unknown) {
    const response = await fetch(`${origin}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`RENDER_RPC_${name}_${response.status}`);
    return response.json();
  }
  return {
    async runOnce() {
      const job: Claimed | null = await rpc('claim_render_job', {});
      if (!job) return false;
      const abort = new AbortController();
      let leaseLost = false;
      const renewal = setInterval(() => {
        void rpc('renew_render_lease', { p_job_id: job.job_id, p_lease_token: job.lease_token })
          .then((valid) => { if (valid !== true) { leaseLost = true; abort.abort(); } })
          .catch(() => { leaseLost = true; abort.abort(); });
      }, 120000);
      renewal.unref();
      try {
        const outputKey = `${job.owner_id}/${job.job_id}.png`;
        const prior = await fetch(`${origin}/rest/v1/image_assets?storage_key=eq.${encodeURIComponent(outputKey)}&owner_id=eq.${job.owner_id}&role=eq.render_output&status=eq.verified&select=id&limit=1`, {
          headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(8000),
        });
        if (!prior.ok) throw new Error('OUTPUT_LOOKUP_FAILED');
        const priorAsset = (await prior.json())[0];
        if (priorAsset) {
          const completed = await rpc('finish_render_job', { p_job_id: job.job_id,
            p_lease_token: job.lease_token, p_result_asset_id: priorAsset.id, p_error: null });
          if (completed.status !== 'succeeded') throw new Error('LEASE_LOST');
          return true;
        }
        const assets = [...job.snapshot.input_assets].sort((a,b) =>
          (a.role === 'room_photo' ? 0 : 1) - (b.role === 'room_photo' ? 0 : 1));
        const ids = assets.map(a => a.asset_id);
        const rowsResponse = await fetch(`${origin}/rest/v1/image_assets?select=id,owner_id,project_id,product_id,role,storage_key,sha256,mime_type,status&id=in.(${ids.join(',')})`, {
          headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(15000),
        });
        if (!rowsResponse.ok) throw new Error('ASSET_LOOKUP_FAILED');
        const rows = await rowsResponse.json();
        const byId = new Map<string, any>(rows.map((row: any) => [row.id, row]));
        const images: InputImage[] = [];
        for (const asset of assets) {
          const row = byId.get(asset.asset_id);
          if (!row || row.owner_id !== job.owner_id || row.sha256 !== asset.sha256 || row.role !== asset.role ||
              (row.role === 'product_reference' ? row.status !== 'approved' : !['verified','approved'].includes(row.status))) throw new Error('ASSET_CHANGED');
          const bucket = row.role === 'room_photo' ? 'room-draft-photos' : 'catalog-reference-staging';
          const download = await fetch(`${origin}/storage/v1/object/authenticated/${bucket}/${row.storage_key}`, {
            headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(30000),
          });
          if (!download.ok) throw new Error('ASSET_DOWNLOAD_FAILED');
          const bytes = new Uint8Array(await download.arrayBuffer());
          if (createHash('sha256').update(bytes).digest('hex') !== row.sha256) throw new Error('ASSET_HASH_MISMATCH');
          images.push({ bytes, mimeType: row.mime_type, role: row.role });
        }
        const productIds = [...new Set(job.snapshot.selection.map(s => s.product_id))];
        const productsResponse = await fetch(`${origin}/rest/v1/catalog_products?select=id,sku,name,category,material,finish,dimensions&status=eq.published&id=in.(${productIds.join(',')})`, {
          headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(8000),
        });
        if (!productsResponse.ok) throw new Error('PRODUCT_LOOKUP_FAILED');
        const products = new Map<string, any>((await productsResponse.json()).map((product: any) => [product.id, product]));
        const selections = job.snapshot.selection.map(s => ({ ...s, product: products.get(s.product_id) }));
        if (selections.some(s => !s.product)) throw new Error('PRODUCT_NOT_PUBLISHED');
        const prompt = `Edit the first room photograph as a realistic architecture visualization. Preserve camera, room geometry, doors, windows and lighting direction. Apply the selected products only in their specified regions. Selections: ${JSON.stringify(selections)}. Instructions: ${job.snapshot.instructions}`;
        const generated = await provider({ images, prompt, ownerId: job.owner_id, signal: abort.signal });
        if (leaseLost) throw new Error('LEASE_LOST');
        const output = await sanitizeImage(generated, 'image/png');
        const key = outputKey;
        const uploaded = await fetch(`${origin}/storage/v1/object/render-output/${key}`, {
          method: 'POST', headers: { apikey: secret, 'Content-Type': 'image/png', 'x-upsert': 'true' },
          body: new Uint8Array(output), cache: 'no-store', signal: AbortSignal.timeout(30000),
        });
        if (!uploaded.ok) throw new Error('OUTPUT_UPLOAD_FAILED');
        const projectResponse = await fetch(`${origin}/rest/v1/project_visits?id=eq.${job.snapshot.room_id}&owner_id=eq.${job.owner_id}&select=project_id&limit=1`, {
          headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(8000),
        });
        if (!projectResponse.ok) throw new Error('PROJECT_LOOKUP_FAILED');
        const projectId = (await projectResponse.json())[0]?.project_id;
        if (!projectId) throw new Error('PROJECT_NOT_FOUND');
        const digest = createHash('sha256').update(output).digest('hex');
        let resultId: string | undefined;
        const lookup = async () => {
          const found = await fetch(`${origin}/rest/v1/image_assets?storage_key=eq.${encodeURIComponent(key)}&select=id,owner_id,sha256&limit=1`, {
            headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(8000),
          });
          if (!found.ok) throw new Error('OUTPUT_REGISTRY_FAILED');
          return (await found.json())[0];
        };
        let existing = await lookup();
        if (!existing) {
          const candidateId = crypto.randomUUID();
          const recorded = await fetch(`${origin}/rest/v1/image_assets?on_conflict=storage_key`, {
            method: 'POST', headers: { apikey: secret, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: JSON.stringify({ id: candidateId, owner_id: job.owner_id, project_id: projectId,
              role: 'render_output', storage_key: key, sha256: digest,
              mime_type: 'image/png', size_bytes: output.length, status: 'verified' }),
            cache: 'no-store', signal: AbortSignal.timeout(15000),
          });
          if (!recorded.ok) throw new Error('OUTPUT_REGISTRY_FAILED');
          existing = await lookup();
        }
        if (!existing || existing.owner_id !== job.owner_id || existing.sha256 !== digest) throw new Error('OUTPUT_REGISTRY_CONFLICT');
        resultId = existing.id;
        const finished = await rpc('finish_render_job', { p_job_id: job.job_id, p_lease_token: job.lease_token,
          p_result_asset_id: resultId, p_error: null });
        if (finished.status !== 'succeeded') throw new Error('LEASE_LOST');
        return true;
      } catch (error) {
        await rpc('finish_render_job', { p_job_id: job.job_id, p_lease_token: job.lease_token,
          p_result_asset_id: null, p_error: error instanceof Error ? error.message : 'RENDER_FAILED' });
        return true;
      } finally { clearInterval(renewal); }
    },
  };
}
