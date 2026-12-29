import { createHash } from 'node:crypto';
import { uuid, validDate, resolvePrice, type PriceVersion } from './domain.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { renderQuotationPdf } from './pdf.ts';
import { normalizeFinishes, roomTitles } from './project-scope.ts';
import { dayBefore } from './quotation-format.ts';
import type { Advisor } from './advisor.ts';
import { areaFinish, ceilingFinish, generalLabel, grossAreas, lineAmount, roundDiv, scaled, stuccoArea, surfaceOf, wallFinish, type GeneralFinish } from './general-prices.ts';

export class QuotationError extends Error {
  status: number; code: string;
  /** Qué falta y dónde: permite decir «Cocina: Mueble alto no tiene tarifa» en vez de un aviso general. */
  issues: PricingIssue[];
  constructor(status: number, code: string, issues: PricingIssue[] = []) {
    super(code); this.status = status; this.code = code; this.issues = issues;
  }
}
/** Un producto o acabado que impide calcular la cotización. Sin ambiente: es de todo el apartamento. */
export type PricingIssue = { code: string; name: string; room_id?: string; room?: string };

export type QuotationDiscount = { type: 'percent' | 'amount'; value: string };
export type QuotationIva = { enabled: boolean; rate: string };
export type QuotationRequest = {
  project_id: string; discount: QuotationDiscount | null; iva: QuotationIva | null;
  /** Huella del cálculo que el asesor confirmó: si algo cambió después, no se emite. */
  check?: string;
};

const AMOUNT = /^\d{1,15}$/;
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

export function validQuotationRequest(value: unknown): value is QuotationRequest {
  if (!value || typeof value !== 'object') return false;
  const r = value as QuotationRequest;
  if (!uuid(r.project_id) || (r.check !== undefined && typeof r.check !== 'string')) return false;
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
const percentOf = (amount: bigint, percent: string) => roundDiv(amount * scaled(percent, 2), BigInt(10000));

export type ResolvedLine = {
  product_id: string; sku: string; name: string; target: string;
  quantity: string; unit: 'unit' | 'm2' | 'ml';
  unit_amount_minor: string; minor_unit_scale: number; currency: string;
  /** `finish`: estucado o cielo raso por m². `area`: precio cerrado por metraje. Sin valor: un producto. */
  kind?: 'finish' | 'area';
  /** Ambiente de la línea; los precios por metraje son de todo el apartamento. */
  room_id?: string; room?: string;
  detail?: string;
};
/** Acabado elegido que no se pudo sumar: falta una medida del ambiente o su tarifa. */
export type PendingFinish = { room_id: string; room?: string; key: 'wall' | 'ceiling'; reason: 'measures' | 'rate' };
export type QuotationLine = ResolvedLine & { line_total_minor: string };
export type QuotationSnapshot = {
  project: { id: string; name: string; client: string; city: string; execution_date: string };
  currency: string; minor_unit_scale: number;
  lines: QuotationLine[];
  discount: QuotationDiscount | null;
  iva: QuotationIva | null;
  /** Vigencia común a todas las tarifas usadas, con la última fecha incluida. Sin `until`, ninguna tiene fecha de cierre. */
  validity: { from: string; until?: string };
  /** Alguna tarifa es inventada para pruebas: la cotización no tiene validez comercial. */
  test_prices?: boolean;
  pending?: PendingFinish[];
  totals: { subtotal_minor: string; discount_minor: string; taxable_minor: string; iva_minor: string; total_minor: string };
  /** Quien prepara la propuesta, como lo escribió en Mi cuenta. Las emitidas antes de existir ese dato no lo tienen. */
  advisor?: Advisor;
};
/** Lo que muestra Mi cuenta: solo el trabajo propio, también para un administrador. */
export type WorkSummary = {
  projects: number; issued: number; issued_this_month: number;
  latest: { id: string; folio: string; issued_at: string; client: string; project_name: string } | null;
};

/** Cada precio es a todo costo: al total no se le suma transporte ni ningún otro cargo. */
export function computeQuotation(input: {
  project: QuotationSnapshot['project'];
  lines: ResolvedLine[];
  discount: QuotationDiscount | null;
  iva: QuotationIva | null;
} & Pick<QuotationSnapshot, 'validity' | 'test_prices' | 'pending'>): QuotationSnapshot {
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
  return {
    project: input.project,
    currency: lines[0].currency,
    minor_unit_scale: lines[0].minor_unit_scale,
    lines,
    discount: input.discount,
    iva: input.iva ? { enabled: input.iva.enabled, rate: input.iva.rate } : null,
    validity: input.validity,
    ...(input.test_prices ? { test_prices: true } : {}),
    ...(input.pending?.length ? { pending: input.pending } : {}),
    totals: {
      subtotal_minor: subtotal.toString(),
      discount_minor: discount.toString(),
      taxable_minor: taxable.toString(),
      iva_minor: iva.toString(),
      total_minor: (taxable + iva).toString(),
    },
  };
}

type PriceRow = PriceVersion & { minor_unit_scale?: number };
type Selection = { product_id: string; sku?: string; name?: string; quantity: string; unit: 'unit' | 'm2' | 'ml'; target: string };
type RateRow = { amount_minor: number | string; valid_from: string; valid_until: string | null; is_test?: boolean };
type GeneralRow = RateRow & { item: string; finish: string };
type CatalogRow = { id: string; sku: string; name: string; category: string; material: string; finish?: string; dimensions?: string };
const STAGED = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:\d{1,6}$/i;
const clean = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');
/** Hay modelos con el mismo nombre y distinto acabado: el documento siempre dice cuál se eligió. */
const productDetail = (p: CatalogRow) => [p.material, p.finish, p.dimensions].map(clean).filter(Boolean).join(' · ').slice(0, 300);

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
  /** Cuenta filas sin traerlas: el total viene al final de Content-Range, por ejemplo «0-0/12». */
  async function count(path: string): Promise<number> {
    const r = await fetch(`${origin}${path}&select=id&limit=1`, { headers: { apikey: secret, Prefer: 'count=exact' }, cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const total = /\/(\d+)$/.exec(r.headers.get('content-range') ?? '')?.[1];
    if (!r.ok || !total) throw new QuotationError(503, 'QUOTATION_NOT_CONFIGURED');
    return Number(total);
  }
  async function buildSnapshot(owner: string, request: QuotationRequest, advisor?: Advisor): Promise<QuotationSnapshot> {
    if (!uuid(owner) || !validQuotationRequest(request)) throw new QuotationError(400, 'INVALID_QUOTATION');
    const project = (await api(`/rest/v1/projects?id=eq.${request.project_id}&owner_id=eq.${owner}&select=id,name,client,city,execution_date,project_type,builder_unit_id&limit=1`))[0];
    if (!project) throw new QuotationError(404, 'NOT_FOUND');
    if (!project.city) throw new QuotationError(422, 'CITY_REQUIRED');
    if (!project.execution_date || !validDate(project.execution_date)) throw new QuotationError(422, 'EXECUTION_DATE_REQUIRED');
    const { city, execution_date: date } = project as { city: string; execution_date: string };
    // Obra gris: piso, muros, pintura y cielo raso tienen un precio cerrado por el metraje del apartamento.
    const byArea = project.project_type === 'obra_gris';
    const inForce = `status=eq.published&city=eq.${enc(city)}&valid_from=lte.${date}`;
    async function list<T>(path: string): Promise<T[]> {
      const rows = await api(`${path}&limit=1001`);
      if (rows.length > 1000) throw new QuotationError(422, 'QUOTATION_TOO_LARGE');
      return rows;
    }

    const visits = await list<{ id: string; name: string; space: string | null; width: string; length: string; wall_height: string }>(
      `/rest/v1/project_visits?project_id=eq.${request.project_id}&owner_id=eq.${owner}&select=id,name,space,width,length,wall_height&order=created_at.asc,id.asc`);
    const configs = visits.length ? await list<{ room_id: string; snapshot: { selection?: Selection[]; finishes?: unknown } | null }>(
      `/rest/v1/room_configuration_drafts?owner_id=eq.${owner}&room_id=in.(${visits.map(v => v.id).join(',')})&select=room_id,snapshot`) : [];
    const titles = roomTitles(visits.map(v => ({ id: v.id, name: v.name ?? '', space: v.space ?? '' })));
    const rooms = visits.flatMap(visit => {
      const snapshot = configs.find(c => c.room_id === visit.id)?.snapshot;
      return snapshot ? [{ visit, room: { room_id: visit.id, room: titles.get(visit.id)! },
        selection: snapshot.selection ?? [], finishes: normalizeFinishes(snapshot.finishes) }] : [];
    });
    const selections = rooms.flatMap(r => r.selection);
    const issues: PricingIssue[] = [];
    const issue = (code: string, name: string | undefined, room?: { room_id: string; room: string }) =>
      issues.push({ code, name: name || 'Producto sin nombre', ...room });
    /** Reúne todo lo que falta antes de detenerse: así se corrige de una vez. */
    const stopOnIssues = () => { if (issues.length) throw new QuotationError(422, issues[0].code, issues.slice(0, 200)); };
    for (const { room, selection } of rooms) for (const s of selection) {
      if (!['unit','m2','ml'].includes(s.unit) || !/^\d{1,6}(\.\d{1,3})?$/.test(s.quantity) ||
        Number(s.quantity) <= 0 || (s.unit === 'unit' && !Number.isInteger(Number(s.quantity))) ||
        typeof s.target !== 'string' || !s.target.trim()) issue('INVALID_SELECTION', s.name, room);
      else if (!uuid(s.product_id) && !STAGED.test(s.product_id)) issue('PRODUCT_NOT_PUBLISHED', s.name, room);
    }
    if (selections.length > 1000) throw new QuotationError(422, 'INVALID_SELECTION');
    stopOnIssues();

    // Una referencia en revisión se identifica por su fila importada, nunca por el código:
    // hay códigos repetidos que son productos distintos.
    const ids = [...new Set(selections.map(s => s.product_id))];
    const canonical = ids.filter(uuid);
    const staged: string[] = ids.filter(id => !uuid(id));
    const batches = [...new Set(staged.map(id => id.split(':')[0]))].join(',');
    const sourceRows = [...new Set(staged.map(id => id.split(':')[1]))].join(',');
    const byRow = `batch_id=in.(${batches})&source_row=in.(${sourceRows})`;
    const [published, imported, prices, references] = await Promise.all([
      canonical.length ? list<CatalogRow>(`/rest/v1/catalog_products?status=eq.published&id=in.(${canonical.join(',')})&select=id,sku,name,category,material,finish,dimensions`) : [],
      staged.length ? list<{ batch_id: string; source_row: number; product_data: Record<string, unknown> }>(`/rest/v1/catalog_import_staging?${byRow}&select=batch_id,source_row,product_data`) : [],
      canonical.length ? list<PriceRow>(`/rest/v1/price_versions?${inForce}&product_id=in.(${canonical.join(',')})&valid_until=gt.${date}&select=*`) : [],
      staged.length ? list<RateRow & { batch_id: string; source_row: number; unit: Selection['unit'] }>(
        `/rest/v1/catalog_reference_prices?${inForce}&${byRow}&valid_until=gt.${date}&select=batch_id,source_row,unit,amount_minor,valid_from,valid_until,is_test`) : [],
    ]);
    const catalog = new Map<string, CatalogRow>([
      ...published.map((p): [string, CatalogRow] => [p.id, p]),
      ...imported.map((p): [string, CatalogRow] => {
        const id = `${p.batch_id}:${p.source_row}`, d = p.product_data ?? {};
        return [id, { id, sku: clean(d.ID_Producto), name: clean(d.Nombre_Comercial), category: clean(d.Categoria), material: clean(d.Material), finish: clean(d.Acabado_Color), dimensions: clean(d.Medidas_cm) }];
      }),
    ]);

    const used: { valid_from: string; valid_until: string | null; is_test?: boolean }[] = [];
    const general = (finish: GeneralFinish, rate: GeneralRow, line: Pick<ResolvedLine, 'kind' | 'target' | 'quantity' | 'unit' | 'room_id' | 'room' | 'detail'>): ResolvedLine => {
      used.push(rate);
      return { product_id: `${line.kind}:${finish.item}:${finish.finish}`, sku: '', name: generalLabel(finish),
        unit_amount_minor: String(rate.amount_minor), minor_unit_scale: 0, currency: 'COP', ...line };
    };
    const find = (rates: GeneralRow[], { item, finish }: GeneralFinish) => rates.find(r => r.item === item && r.finish === finish);
    const productLine = (selection: Selection, product: CatalogRow, room: { room_id: string; room: string }): ResolvedLine | string => {
      const detail = productDetail(product);
      const line = { product_id: product.id, sku: product.sku, name: product.name, target: selection.target, quantity: selection.quantity, unit: selection.unit, ...room, ...(detail ? { detail } : {}) };
      if (uuid(product.id)) {
        const result = resolvePrice(prices, product.id, city, date);
        if (result.status !== 'available') return 'PRICE_NOT_FOUND';
        if (selection.unit !== result.price.unit) return 'PRICE_UNIT_MISMATCH';
        used.push(result.price);
        return { ...line, unit_amount_minor: String(result.price.unit_amount_minor), minor_unit_scale: (result.price as PriceRow).minor_unit_scale ?? 0, currency: result.price.currency };
      }
      const rates = references.filter(r => `${r.batch_id}:${r.source_row}` === product.id);
      if (rates.length !== 1) return 'PRICE_NOT_FOUND';
      if (selection.unit !== rates[0].unit) return 'PRICE_UNIT_MISMATCH';
      used.push(rates[0]);
      return { ...line, unit_amount_minor: String(rates[0].amount_minor), minor_unit_scale: 0, currency: 'COP' };
    };

    const lines: ResolvedLine[] = [];
    const pending: PendingFinish[] = [];
    // Trabajos por metraje: un solo precio por trabajo para todo el apartamento.
    const closed = new Map<string, { finish: GeneralFinish; references: Set<string> }[]>();
    const addClosed = (finish: GeneralFinish, reference?: string) => {
      const work = finish.finish.startsWith('enchape_') ? 'enchape' : finish.item;
      const options = closed.get(work) ?? [];
      let option = options.find(o => o.finish.finish === finish.finish);
      if (!option) options.push(option = { finish, references: new Set() });
      if (reference) option.references.add(reference);
      closed.set(work, options);
    };
    const finishRates = !byArea && rooms.some(r => wallFinish(r.finishes) || ceilingFinish(r.finishes))
      ? await list<GeneralRow>(`/rest/v1/finish_prices?${inForce}&valid_until=gt.${date}&select=item,finish,amount_minor,valid_from,valid_until,is_test`) : [];
    for (const { visit, room, selection, finishes } of rooms) {
      const tiles: Selection[] = [];
      for (const s of selection) {
        const product = catalog.get(s.product_id);
        if (!product) { issue('PRODUCT_NOT_PUBLISHED', s.name || s.sku, room); continue; }
        if (s.sku && product.sku !== clean(s.sku)) { issue('PRODUCT_ID_MISMATCH', s.name || product.name, room); continue; }
        const surface = surfaceOf(product.category, { name: product.name, target: s.target });
        if (surface === 'enchape') tiles.push(s);
        if (byArea && surface) addClosed(areaFinish(surface, product.material), product.name);
        else {
          const line = productLine(s, product, room);
          if (typeof line === 'string') issue(line, product.name, room);
          else lines.push(line);
        }
      }
      const wall = wallFinish(finishes), ceiling = ceilingFinish(finishes);
      if (byArea) {
        // La pintura no se elige aparte: acompaña a los muros estucados.
        if (wall) { addClosed(wall); addClosed({ item: 'pintura', finish: 'general' }); }
        if (ceiling) addClosed(ceiling);
        continue;
      }
      const areas = grossAreas(visit.width, visit.length, visit.wall_height);
      for (const [key, finish, area, target] of [
        ['wall', wall, stuccoArea(areas.Paredes, tiles), 'Paredes'],
        ['ceiling', ceiling, areas.Piso ? Number(areas.Piso.toFixed(3)) : null, 'Cielo raso'],
      ] as const) {
        // Con área cero el enchape ya cubre los cuatro muros: no hay nada que estucar.
        if (!finish || area === 0) continue;
        const rate = find(finishRates, finish);
        if (area === null || area >= 1000000 || !rate) {
          pending.push({ ...room, key, reason: rate ? 'measures' : 'rate' });
          continue;
        }
        lines.push(general(finish, rate, { kind: 'finish', target, quantity: String(area), unit: 'm2', ...room }));
      }
    }
    if (closed.size) {
      const unit = project.builder_unit_id
        ? (await api(`/rest/v1/builder_project_units?id=eq.${project.builder_unit_id}&select=area_m2&limit=1`))[0] : null;
      if (!unit) {
        issue('AREA_PRICE_PENDING', 'Metraje del apartamento');
        stopOnIssues();
      }
      const area = Number(unit.area_m2);
      const rates = await list<GeneralRow>(`/rest/v1/obra_gris_area_prices?${inForce}&area_m2=eq.${area}&or=(valid_until.is.null,valid_until.gt.${date})&select=item,finish,amount_minor,valid_from,valid_until,is_test`);
      const works = ['piso', 'muros', 'enchape', 'pintura', 'cielo_raso'].flatMap(work => {
        const options = (closed.get(work) ?? []).flatMap(o => {
          const rate = find(rates, o.finish);
          if (!rate) issue('AREA_PRICE_PENDING', generalLabel(o.finish));
          return rate ? [{ ...o, rate }] : [];
        });
        if (!options.length) return [];
        // Si los ambientes mezclan acabados, el apartamento se cobra con el de mayor precio.
        const top = options.reduce((a, b) => (BigInt(b.rate.amount_minor) > BigInt(a.rate.amount_minor) ? b : a));
        const names = [...new Set(options.flatMap(o => [...o.references]))].join(', ');
        return [general(top.finish, top.rate, { kind: 'area', target: 'Todo el apartamento', quantity: '1', unit: 'unit',
          detail: [`${area.toLocaleString('es-CO')} m²`, names].filter(Boolean).join(' · ').slice(0, 300) })];
      });
      lines.unshift(...works);
    }
    // Un acabado pendiente no detiene la cotización salvo que no haya nada más. Las medidas van primero: las puede poner el asesor.
    if (issues.length || !lines.length) for (const reason of ['measures', 'rate'] as const) for (const p of pending) {
      if (p.reason === reason) issue(reason === 'measures' ? 'MEASURES_REQUIRED' : 'PRICE_NOT_FOUND',
        p.key === 'wall' ? 'Estucado de paredes' : 'Cielo raso', { room_id: p.room_id, room: p.room! });
    }
    stopOnIssues();
    if (!lines.length) throw new QuotationError(422, 'NO_SELECTION');

    const end = used.flatMap(rate => rate.valid_until ?? []).sort()[0];
    const snapshot = computeQuotation({
      project: { id: project.id, name: project.name, client: project.client, city, execution_date: date },
      lines,
      validity: {
        from: used.map(rate => rate.valid_from).sort().at(-1)!,
        ...(end ? { until: dayBefore(end) } : {}),
      },
      test_prices: used.some(rate => rate.is_test),
      pending,
      discount: request.discount ?? null,
      iva: request.iva ?? null,
    });
    return advisor ? { ...snapshot, advisor } : snapshot;
  }
  const fingerprint = (s: QuotationSnapshot) => createHash('sha256').update(JSON.stringify(
    [s.project, s.lines, s.discount, s.iva?.enabled ? s.iva : null, s.validity, s.test_prices, s.pending, s.totals, s.advisor])).digest('hex');
  return {
    async preview(owner: string, request: QuotationRequest, advisor?: Advisor) {
      const snapshot = await buildSnapshot(owner, request, advisor);
      return { ...snapshot, check: fingerprint(snapshot) };
    },
    async issue(owner: string, request: QuotationRequest, idempotencyKey: string, advisor?: Advisor) {
      if (!uuid(idempotencyKey)) throw new QuotationError(400, 'IDEMPOTENCY_KEY_REQUIRED');
      const snapshot = await buildSnapshot(owner, request, advisor);
      // Lo emitido no se puede corregir: solo sale lo que se vio al confirmar.
      if (request.check !== undefined && request.check !== fingerprint(snapshot)) throw new QuotationError(409, 'QUOTATION_CHANGED');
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
    async summary(owner: string): Promise<WorkSummary> {
      if (!uuid(owner)) throw new QuotationError(400, 'INVALID_QUOTATION');
      const own = `/rest/v1/quotations?owner_id=eq.${owner}`;
      // El mes empieza a medianoche en Colombia, no en UTC.
      const month = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).slice(0, 7);
      const [projects, issued, issuedThisMonth, [latest]] = await Promise.all([
        count(`/rest/v1/projects?owner_id=eq.${owner}`),
        count(own),
        count(`${own}&created_at=gte.${enc(`${month}-01T00:00:00-05:00`)}`),
        api(`${own}&select=id,folio,issued_at:created_at,client:snapshot->project->>client,project_name:snapshot->project->>name&order=created_at.desc,id.desc&limit=1`),
      ]);
      return { projects, issued, issued_this_month: issuedThisMonth, latest: latest ?? null };
    },
    async list(owner: string, projectId: string, offset = 0) {
      if (!uuid(owner) || !uuid(projectId) || !Number.isSafeInteger(offset) || offset < 0) throw new QuotationError(400, 'INVALID_QUOTATION');
      const rows = await api(`/rest/v1/quotations?owner_id=eq.${owner}&project_id=eq.${projectId}&select=id,folio,created_at,snapshot&order=created_at.desc,id.desc&limit=50&offset=${offset}`);
      return rows.map((r: { id: string; folio: string; created_at: string; snapshot: QuotationSnapshot }) => ({ id: r.id, folio: r.folio, issued_at: r.created_at, totals: r.snapshot?.totals ?? null, ...(r.snapshot?.test_prices ? { test_prices: true } : {}) }));
    },
  };
}
