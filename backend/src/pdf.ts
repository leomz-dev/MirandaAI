import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { QuotationSnapshot } from './quotations.ts';

function money(minor: string, scale: number, currency: string) {
  const value = BigInt(minor);
  const negative = value < 0;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale) || '0';
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = scale ? `,${digits.slice(-scale)}` : '';
  return `${negative ? '-' : ''}${currency} ${grouped}${fraction}`;
}

// The official file is built only from the immutable issued snapshot.
export async function renderQuotationPdf(snapshot: QuotationSnapshot, folio: string, issuedAt: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]);
  let y = 796;
  const clean = (s: unknown) => String(s ?? '').replace(/[^\x20-\x7e\u00a0-\u00ff]/g, ' ');
  const draw = (value: unknown, size = 10, weight: 'normal' | 'bold' = 'normal') => {
    const selected = weight === 'bold' ? bold : font;
    const words = clean(value).split(/\s+/);
    let line = '';
    const flush = () => {
      if (y < 55) { page = pdf.addPage([595, 842]); y = 796; }
      page.drawText(line, { x: 45, y, size, font: selected });
      y -= size + 7;
      line = '';
    };
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && selected.widthOfTextAtSize(candidate, size) > 505) flush();
      line = line ? `${line} ${word}` : word;
    }
    if (line) flush();
  };
  draw('Miranda Innovacion en Ingenieria y Arquitectura S.A.S.', 14, 'bold');
  draw(`Cotizacion ${folio} | Emitida ${issuedAt.slice(0, 10)}`, 11, 'bold');
  y -= 9;
  draw(`Proyecto: ${snapshot.project.name} | Cliente: ${snapshot.project.client}`);
  draw(`Ciudad: ${snapshot.project.city} | Fecha de ejecucion: ${snapshot.project.execution_date}`);
  y -= 12;
  for (const line of snapshot.lines) {
    draw(`${line.sku} - ${line.name} | ${line.target} | ${line.quantity} ${line.unit} x ${money(line.unit_amount_minor,line.minor_unit_scale,line.currency)} = ${money(line.line_total_minor,line.minor_unit_scale,line.currency)}`);
  }
  y -= 14;
  draw(`Subtotal: ${money(snapshot.totals.subtotal_minor,snapshot.minor_unit_scale,snapshot.currency)}`);
  draw(`Descuento: ${money(snapshot.totals.discount_minor,snapshot.minor_unit_scale,snapshot.currency)}`);
  draw(`IVA: ${money(snapshot.totals.iva_minor,snapshot.minor_unit_scale,snapshot.currency)}`);
  draw(`Transporte: ${money(snapshot.totals.transport_minor,snapshot.minor_unit_scale,snapshot.currency)}`);
  draw(`TOTAL: ${money(snapshot.totals.total_minor,snapshot.minor_unit_scale,snapshot.currency)}`, 13, 'bold');
  return pdf.save();
}
