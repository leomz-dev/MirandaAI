export type PriceVersion = {
  id: string; product_id: string; city: string; currency: string;
  valid_from: string; valid_until: string | null; unit_amount_minor: string; unit: 'unit' | 'm2' | 'ml';
  status: 'draft' | 'published' | 'retired';
};
export type PriceResult = { status: 'available'; price: PriceVersion; execution_date: string } | { status: 'execution_date_required' | 'price_not_found' | 'ambiguous_price' };
export function resolvePrice(prices: PriceVersion[], productId: string, city: string, executionDate: string): PriceResult {
  if (!validDate(executionDate)) return { status: 'execution_date_required' };
  const matches = prices.filter(p => p.product_id === productId && p.city === city && p.status === 'published' && p.valid_from <= executionDate && (!p.valid_until || executionDate < p.valid_until));
  if (!matches.length) return { status: 'price_not_found' };
  if (matches.length !== 1) return { status: 'ambiguous_price' };
  return { status: 'available', price: matches[0], execution_date: executionDate };
}
export function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) === date;
}
export const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export type AssetInput = { asset_id: string; role: 'room_photo' | 'product_reference'; sha256: string; product_id?: string };
export type RenderInput = { room_id: string; source_revision: number; input_assets: AssetInput[]; selection: { product_id: string; variant_id?: string; finish_id?: string; target_region: string }[]; instructions: string; output_spec?: { format: 'png' | 'jpeg'; width: number; height: number } };
export function validateRender(value: unknown): value is RenderInput {
  if (!value || typeof value !== 'object') return false;
  const r = value as RenderInput;
  return uuid(r.room_id) && Number.isSafeInteger(r.source_revision) && r.source_revision > 0 &&
    typeof r.instructions === 'string' && r.instructions.length <= 2000 &&
    Array.isArray(r.input_assets) && r.input_assets.length > 0 && r.input_assets.length <= 8 &&
    r.input_assets.every(a => a && typeof a === 'object') &&
    r.input_assets.filter(a => a.role === 'room_photo').length === 1 &&
    new Set(r.input_assets.map(a => a.asset_id)).size === r.input_assets.length &&
    r.input_assets.every(a => uuid(a.asset_id) && ['room_photo','product_reference'].includes(a.role) && /^[0-9a-f]{64}$/i.test(a.sha256) && (a.role !== 'product_reference' || uuid(a.product_id))) &&
    Array.isArray(r.selection) && r.selection.length > 0 && r.selection.length <= 20 &&
    r.selection.every(s => s && typeof s === 'object' && uuid(s.product_id) && typeof s.target_region === 'string' && s.target_region.length > 0 && s.target_region.length <= 80) &&
    (!r.output_spec || (['png','jpeg'].includes(r.output_spec.format) && [r.output_spec.width,r.output_spec.height].every(n => Number.isInteger(n) && n >= 256 && n <= 2048)));
}
export async function renderFingerprint(input: RenderInput) {
  // IDs/revision are derived or verified against owned, approved DB rows before use.
  const canonical = JSON.stringify({ room_id: input.room_id, source_revision: input.source_revision,
    input_assets: [...input.input_assets].map(a => ({ asset_id:a.asset_id, role:a.role, sha256:a.sha256.toLowerCase(), product_id:a.product_id ?? null })).sort((a,b) => a.asset_id.localeCompare(b.asset_id)),
    selection: [...input.selection].map(s => ({ product_id:s.product_id, variant_id:s.variant_id ?? null, finish_id:s.finish_id ?? null, target_region:s.target_region })).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    instructions: input.instructions.trim(), output_spec: input.output_spec ?? null });
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical)))].map(b => b.toString(16).padStart(2,'0')).join('');
}
export interface RenderProvider {
  // Executed only by a worker after durable claim, asset/selection authorization,
  // budget reservation and provider policy approval. Never in an HTTP request.
  submit(input: RenderInput, signal: AbortSignal): Promise<{ providerReference: string }>;
  cancel(providerReference: string, signal: AbortSignal): Promise<void>;
}
export interface RenderQueue {
  // Must atomically reserve capacity, validate owned revision/assets, deduplicate
  // owner+idempotency key+fingerprint, insert job+outbox, or return 409/429.
  get(jobId: string, ownerId: string): Promise<{ job_id: string; status: string; source_revision: number } | null>;
  enqueue(input: RenderInput, context: { ownerId: string; idempotencyKey: string; fingerprint: string }): Promise<{ job_id: string; status: 'queued' }>;
}
