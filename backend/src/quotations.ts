import { uuid, validDate, resolvePrice, type PriceVersion } from './domain.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { renderQuotationPdf } from './pdf.ts';

export class QuotationError extends Error {
  status: number; code: string;
  constructor(status: number, code: string) { super(code); this.status = status; this.code = code; }
}

export type QuotationDiscount = { type: 'percent' | 'amount'; value: string };
export type QuotationIva = { enabled: boolean; rate: string };
export type QuotationRequest = { project_id: string; discount: QuotationDiscount | null; iva: QuotationIva | null };

const AMOUNT = /^\d{1,15}$/;
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

export function validQuotationRequest(value: unknown): value is QuotationRequest {
  if (!value || typeof value !== 'object') return false;
  const r = value as QuotationRequest;
  if (!uuid(r.project_id)) return false;
  if (r.discount != null) {
    if (typeof r.discount !== 'object' || !['percent', 'amount'].includes(r.discount.type) || typeof r.discount.value !== 'string') return false;
    if (r.discount.type === 'percent' ? !PERCENT.test(r.discount.value) || Number(r.discount.value) > 100 : !AMOUNT.test(r.discount.value)) return false;
  }
  if (r.iva != null) {
    if (typeof r.iva !== 'object' || typeof r.iva.enabled !== 'boolean' || typeof r.iva.rate !== 'string') return false;
    if (!PERCENT.test(r.iva.rate) || Number(r.iva.rate) > 100) return false;
  }
  return true;
}

// Money is integer minor units. Quantities carry up to 3 decimals, rates up to 2.
// BigInt() en vez de literales `n`: el typecheck del frontend apunta a ES2017.
const BIG_TEN = BigInt(10);
const scaled = (value: string, decimals: number) => {
  const [whole, frac = ''] = value.split('.');
  return BigInt(whole) * BIG_TEN ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals));
};
const roundDiv = (numerator: bigint, denominator: bigint) => (numerator + denominator / BigInt(2)) / denominator;
const lineAmount = (unitAmountMinor: bigint, quantity: string) => roundDiv(unitAmountMinor * scaled(quantity, 3), BigInt(1000));
const percentOf = (amount: bigint, percent: string) => roundDiv(amount * scaled(percent, 2), BigInt(10000));

export type ResolvedLine = {
  product_id: string; sku: string; name: string; target: string;
  quantity: string; unit: 'unit' | 'm2' | 'ml';
  unit_amount_minor: string; minor_unit_scale: number; currency: string;
};
export type QuotationLine = ResolvedLine & { line_total_minor: string };
export type QuotationTransport = { city: string; amount_minor: string; valid_from: string; valid_until: string };
export type QuotationSnapshot = {
  project: { id: string; name: string; client: string; city: string; execution_date: string };
  currency: string; minor_unit_scale: number;
  lines: QuotationLine[];
  discount: QuotationDiscount | null;
  iva: QuotationIva | null;
  transport: QuotationTransport;
  totals: { subtotal_minor: string; discount_minor: string; taxable_minor: string; iva_minor: string; transport_minor: string; total_minor: string };
};

export function computeQuotation(input: {
  project: QuotationSnapshot['project'];
  lines: ResolvedLine[];
  transport: QuotationTransport;
  discount: QuotationDiscount | null;
  iva: QuotationIva | null;
}): QuotationSnapshot {
  if (!input.lines.length) throw new QuotationError(422, 'NO_SELECTION');
  let subtotal = BigInt(0);
  const lines: QuotationLine[] = input.lines.map(line => {
    const amount = lineAmount(BigInt(line.unit_amount_minor), line.quantity);
    subtotal += amount;
    return { ...line, line_total_minor: amount.toString() };
  });
  let discount = BigInt(0);
  if (input.discount) {
    discount = input.discount.type === 'percent' ? percentOf(subtotal, input.discount.value) : BigInt(input.discount.value);
    if (discount > subtotal) discount = subtotal;
  }
  const taxable = subtotal - discount;
  const iva = input.iva && input.iva.enabled ? percentOf(taxable, input.iva.rate) : BigInt(0);
  const transport = BigInt(input.transport.amount_minor);
  return {
    project: input.project,
    currency: lines[0].currency,
    minor_unit_scale: lines[0].minor_unit_scale,
    lines,
    discount: input.discount,
    iva: input.iva ? { enabled: input.iva.enabled, rate: input.iva.rate } : null,
    transport: input.transport,
    totals: {
      subtotal_minor: subtotal.toString(),
      discount_minor: discount.toString(),
      taxable_minor: taxable.toString(),
      iva_minor: iva.toString(),
      transport_minor: transport.toString(),
      total_minor: (taxable + iva + transport).toString(),
    },
  };
}

type PriceRow = PriceVersion & { minor_unit_scale?: number };
type Selection = { product_id: string; sku?: string; name?: string; quantity: string; unit: 'unit' | 'm2' | 'ml'; target: string };

export function quotationService(origin: string, secret: string, allowedOrigin?: string) {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) throw new QuotationError(503, 'QUOTATION_NOT_CONFIGURED');
  async function api(path: string, body?: unknown) {
    const r = await fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { apikey: secret, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new QuotationError(503, 'QUOTATION_NOT_CONFIGURED');
    return r.json();
  }
  const enc = encodeURIComponent;
  async function documentState(owner: string, record: { id: string; folio: string; snapshot: QuotationSnapshot; created_at: string }, readOnly = false) {
    const key = `${owner}/${record.id}.pdf`;
    const rows = await api(`/rest/v1/quotation_documents?quotation_id=eq.${record.id}&owner_id=eq.${owner}&select=status,storage_key&limit=1`).catch(() => null);
    // Issued folios remain readable even if the separate archive is temporarily offline.
    if (!rows) return { pdf_status: 'pending', pdf_url: null };
    let status = rows[0]?.status === 'archived' ? 'archived' : 'pending';
    if (status === 'pending' && !readOnly) {
      try {
        const bytes = await renderQuotationPdf(record.snapshot, record.folio, record.created_at);
        const uploaded = await fetch(`${origin}/storage/v1/object/quotation-pdfs/${key}`, {
          method: 'POST',
          headers: { apikey: secret, 'Content-Type': 'application/pdf', 'x-upsert': 'true' },
          body: new Uint8Array(bytes),
          cache: 'no-store',
          signal: AbortSignal.timeout(15000),
        });
        if (!uploaded.ok) throw new Error('PDF_UPLOAD_FAILED');
        const archived = await api('/rest/v1/rpc/archive_quotation_pdf', {
          p_owner_id: owner, p_quotation_id: record.id, p_storage_key: key,
        });
        if (archived.status !== 'archived') throw new Error('PDF_ARCHIVE_FAILED');
        status = 'archived';
      } catch {
        // The folio is already issued. A later GET or idempotent replay retries.
      }
    }
    let pdfUrl: string | null = null;
    if (status === 'archived') {
      try {
        const signed = await api(`/storage/v1/object/sign/quotation-pdfs/${key}`, { expiresIn: 600 });
        if (typeof signed.signedURL === 'string') pdfUrl = `${origin}/storage/v1${signed.signedURL}`;
      } catch {
        // The archived file remains available for a later signed URL request.
      }
    }
    return { pdf_status: status, pdf_url: pdfUrl };
  }
  async function buildSnapshot(owner: string, request: QuotationRequest): Promise<QuotationSnapshot> {
    if (!uuid(owner) || !validQuotationRequest(request)) throw new QuotationError(400, 'INVALID_QUOTATION');
    const project = (await api(`/rest/v1/projects?id=eq.${request.project_id}&owner_id=eq.${owner}&select=id,name,client,city,execution_date,project_type&limit=1`))[0];
    if (!project) throw new QuotationError(404, 'NOT_FOUND');
    // Obra gris se cotiza con precio cerrado por metraje del apartamento, no con tarifas por m².
    // Esos valores están en revisión comercial: hasta tenerlos no se emite un importe.
    if (project.project_type === 'obra_gris') throw new QuotationError(422, 'AREA_PRICE_PENDING');
    if (!project.city) throw new QuotationError(422, 'CITY_REQUIRED');
    if (!project.execution_date || !validDate(project.execution_date)) throw new QuotationError(422, 'EXECUTION_DATE_REQUIRED');
    const visits = await api(`/rest/v1/project_visits?project_id=eq.${request.project_id}&owner_id=eq.${owner}&select=id&limit=1001`);
    if (visits.length > 1000) throw new QuotationError(422, 'QUOTATION_TOO_LARGE');
    const roomIds = visits.map((v: { id: string }) => v.id);
    const selections: Selection[] = [];
    if (roomIds.length) {
      const configs = await api(`/rest/v1/room_configuration_drafts?owner_id=eq.${owner}&room_id=in.(${roomIds.join(',')})&select=snapshot&limit=1001`);
      if (configs.length > 1000) throw new QuotationError(422, 'QUOTATION_TOO_LARGE');
      for (const c of configs) for (const s of c.snapshot?.selection ?? []) selections.push(s);
    }
    if (!selections.length) throw new QuotationError(422, 'NO_SELECTION');
    if (selections.length > 1000 || selections.some(s =>
      !['unit','m2','ml'].includes(s.unit) || !/^\d{1,6}(\.\d{1,3})?$/.test(s.quantity) ||
      Number(s.quantity) <= 0 || (s.unit === 'unit' && !Number.isInteger(Number(s.quantity))) ||
      typeof s.target !== 'string' || !s.target.trim()
    )) throw new QuotationError(422, 'INVALID_SELECTION');
    // Review SKUs can refer to a different commercial product. Only canonical IDs are billable.
    if (selections.some(s => !uuid(s.product_id))) throw new QuotationError(422, 'PRODUCT_NOT_PUBLISHED');
    const ids = [...new Set(selections.map(s => s.product_id))];
    const products = await api(`/rest/v1/catalog_products?status=eq.published&id=in.(${ids.join(',')})&select=id,sku,name&limit=1001`);
    if (products.length > 1000) throw new QuotationError(422, 'QUOTATION_TOO_LARGE');
    const byId = new Map(products.map((p: { id: string }) => [p.id, p]));
    const resolved = selections.map(s => {
      const product = byId.get(s.product_id);
      if (!product) throw new QuotationError(422, 'PRODUCT_NOT_PUBLISHED');
      if (s.sku && (product as { sku: string }).sku !== s.sku) throw new QuotationError(422, 'PRODUCT_ID_MISMATCH');
      return { product: product as { id: string; sku: string; name: string }, selection: s };
    });
    const productIds = [...new Set(resolved.map(r => r.product.id))];
    const prices: PriceRow[] = await api(`/rest/v1/price_versions?status=eq.published&city=eq.${enc(project.city)}&product_id=in.(${productIds.join(',')})&valid_from=lte.${project.execution_date}&valid_until=gt.${project.execution_date}&select=*&limit=1001`);
    if (prices.length > 1000) throw new QuotationError(422, 'QUOTATION_TOO_LARGE');
    const lines: ResolvedLine[] = resolved.map(({ product, selection }) => {
      const result = resolvePrice(prices, product.id, project.city, project.execution_date);
      if (result.status !== 'available') throw new QuotationError(422, 'PRICE_NOT_FOUND');
      if (selection.unit !== result.price.unit) throw new QuotationError(422, 'PRICE_UNIT_MISMATCH');
      return {
        product_id: product.id, sku: product.sku, name: product.name,
        target: selection.target, quantity: selection.quantity, unit: selection.unit,
        unit_amount_minor: result.price.unit_amount_minor, minor_unit_scale: prices.find(p => p.id === result.price.id)?.minor_unit_scale ?? 0, currency: result.price.currency,
      };
    });
    const transports = await api(`/rest/v1/transport_rates?status=eq.published&city=eq.${enc(project.city)}&valid_from=lte.${project.execution_date}&valid_until=gt.${project.execution_date}&select=city,amount_minor,currency,valid_from,valid_until&limit=2`);
    if (!transports.length) throw new QuotationError(422, 'TRANSPORT_NOT_FOUND');
    if (transports.length > 1) throw new QuotationError(409, 'AMBIGUOUS_TRANSPORT');
    return computeQuotation({
      project: { id: project.id, name: project.name, client: project.client, city: project.city, execution_date: project.execution_date },
      lines,
      transport: { city: transports[0].city, amount_minor: String(transports[0].amount_minor), valid_from: transports[0].valid_from, valid_until: transports[0].valid_until },
      discount: request.discount ?? null,
      iva: request.iva ?? null,
    });
  }
  return {
    async preview(owner: string, request: QuotationRequest) { return buildSnapshot(owner, request); },
    async issue(owner: string, request: QuotationRequest, idempotencyKey: string) {
      if (!uuid(idempotencyKey)) throw new QuotationError(400, 'IDEMPOTENCY_KEY_REQUIRED');
      const snapshot = await buildSnapshot(owner, request);
      const result = await api('/rest/v1/rpc/issue_quotation', { p_owner_id: owner, p_project_id: request.project_id, p_idempotency_key: idempotencyKey, p_snapshot: snapshot });
      if (result.status === 'not_found') throw new QuotationError(404, 'NOT_FOUND');
      if (result.status === 'idempotency_conflict') throw new QuotationError(409, 'IDEMPOTENCY_CONFLICT');
      if (result.status !== 'issued' && result.status !== 'replayed') throw new QuotationError(400, 'INVALID_QUOTATION');
      return { ...result.record.snapshot, id: result.record.id, folio: result.record.folio, issued_at: result.record.created_at, replayed: result.status === 'replayed', ...(await documentState(owner, result.record)) };
    },
    async get(owner: string, id: string, readOnly = false) {
      if (!uuid(owner) || !uuid(id)) throw new QuotationError(400, 'INVALID_QUOTATION');
      const row = (await api(`/rest/v1/quotations?id=eq.${id}&owner_id=eq.${owner}&select=id,folio,snapshot,created_at&limit=1`))[0];
      if (!row) throw new QuotationError(404, 'NOT_FOUND');
      return { ...row.snapshot, id: row.id, folio: row.folio, issued_at: row.created_at, ...(await documentState(owner, row, readOnly)) };
    },
    async list(owner: string, projectId: string, offset = 0) {
      if (!uuid(owner) || !uuid(projectId) || !Number.isSafeInteger(offset) || offset < 0) throw new QuotationError(400, 'INVALID_QUOTATION');
      const rows = await api(`/rest/v1/quotations?owner_id=eq.${owner}&project_id=eq.${projectId}&select=id,folio,created_at,snapshot&order=created_at.desc,id.desc&limit=50&offset=${offset}`);
      return rows.map((r: { id: string; folio: string; created_at: string; snapshot: QuotationSnapshot }) => ({ id: r.id, folio: r.folio, issued_at: r.created_at, totals: r.snapshot?.totals ?? null }));
    },
  };
}
