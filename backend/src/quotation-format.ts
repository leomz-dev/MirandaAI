import { pendingLabel } from './general-prices.ts';
import type { QuotationLine, QuotationSnapshot } from './quotations.ts';

// Textos de la cotización. Los comparten la pantalla, la presentación al cliente y el PDF oficial,
// para que los tres digan lo mismo con las mismas palabras.
export const COMPANY = 'Miranda Innovación en Ingeniería y Arquitectura S.A.S.';
export const TEST_PRICES_NOTICE = 'Precios de prueba, sin validez comercial.';

/** Un día suelto (2027-01-01) no cambia de zona; un instante se lee con la hora de Colombia. */
export function dateLabel(value?: string | null): string {
  if (!value) return 'Sin fecha';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(day ? `${value}T12:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? 'Sin fecha' : date.toLocaleDateString('es-CO', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: day ? 'UTC' : 'America/Bogota',
  });
}

export const dayBefore = (date: string) => new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);

export function formatMinor(minor: string, scale: number, currency: string): string {
  const value = Number(minor) / 10 ** scale;
  return new Intl.NumberFormat('es-CO', {
    style: 'currency', currency, minimumFractionDigits: scale, maximumFractionDigits: scale,
  }).format(Number.isFinite(value) ? value : 0);
}

/** Decimales con coma, como se escriben en Colombia. */
export const decimalLabel = (value: string | number) =>
  Number(value).toLocaleString('es-CO', { maximumFractionDigits: 3 });

export function quantityLabel({ quantity, unit }: Pick<QuotationLine, 'quantity' | 'unit'>): string {
  const name = unit === 'm2' ? 'm²' : unit === 'ml' ? 'ml' : Number(quantity) === 1 ? 'unidad' : 'unidades';
  return `${decimalLabel(quantity)} ${name}`;
}

/** Vigencia con el último día incluido. Las tarifas guardan el día siguiente como límite. */
export const validityOf = ({ validity, transport }: Pick<QuotationSnapshot, 'validity' | 'transport'>) =>
  validity ?? { from: transport.valid_from, until: dayBefore(transport.valid_until) };

export const ivaNote = ({ iva }: Pick<QuotationSnapshot, 'iva'>) =>
  iva?.enabled ? `Incluye IVA del ${decimalLabel(iva.rate)} %.` : 'No incluye IVA.';

/** Lo elegido que el total todavía no suma. Vacío si el total lo cubre todo. */
export const exclusionNote = ({ pending }: Pick<QuotationSnapshot, 'pending'>) =>
  pending?.length ? `No incluye ${pendingLabel(pending)}: su valor está por confirmar.` : '';

export const validityNote = (snapshot: Pick<QuotationSnapshot, 'validity' | 'transport'>) => {
  const { from, until } = validityOf(snapshot);
  return `Precios a todo costo, con tarifas vigentes del ${dateLabel(from)} al ${dateLabel(until)}.`;
};

export const discountLabel = ({ discount }: Pick<QuotationSnapshot, 'discount'>) =>
  discount?.type === 'percent' ? `Descuento del ${decimalLabel(discount.value)} %` : 'Descuento';

export type LineGroup = { key: string; title: string; note: string; closed: boolean; lines: QuotationLine[]; total_minor: string };

/** Una sección por ambiente. En Obra gris va primero lo que cubre el precio por metraje. */
export function groupLines(lines: QuotationLine[]): LineGroup[] {
  const groups = new Map<string, LineGroup>();
  const byArea = lines.some(line => line.kind === 'area');
  for (const line of lines) {
    const closed = line.kind === 'area';
    const key = closed ? 'area' : line.room_id ?? '';
    let group = groups.get(key);
    if (!group) {
      group = {
        key, closed, lines: [], total_minor: '0',
        title: closed ? 'Incluido en el precio por metraje' : line.room || 'Materiales elegidos',
        note: closed ? line.target : byArea ? 'Se cotiza aparte del metraje' : '',
      };
      groups.set(key, group);
    }
    group.lines.push(line);
    group.total_minor = (BigInt(group.total_minor) + BigInt(line.line_total_minor)).toString();
  }
  return Array.from(groups.values());
}
