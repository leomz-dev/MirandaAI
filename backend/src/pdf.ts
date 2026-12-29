import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  COMPANY, TEST_PRICES_NOTICE, dateLabel, decimalLabel, discountLabel, exclusionNote, formatMinor, groupLines, ivaNote, quantityLabel, showSubtotal, validityNote,
} from './quotation-format.ts';
import type { QuotationSnapshot } from './quotations.ts';

// Trazos de frontend/public/studio/logo.svg (106 × 77): el PDF no depende de ningún archivo externo.
const LOGO = {
  gold: [
    'M0.0918421 13.9876L0 58.6504L4.97784 58.6596L5.0605 20.4441L14.8417 24.182L37.9951 11.9854L37.8757 58.8433L42.8535 58.8524L42.9913 3.57266L14.208 19.3787L0.0918421 13.9876Z',
    'M45.1772 58.8524L50.1642 58.8616L50.2836 0L45.2966 2.7369L45.1772 58.8524Z',
    'M52.8551 58.8708L57.8329 58.88L57.9523 2.65422L52.9745 0.0826416L52.8551 58.8708Z',
    'M60.7536 3.50836L61.2679 58.88H66.2549L65.961 39.1982L98.5191 39.2625L98.4823 58.8341H103.46L103.534 24.8617L60.7536 3.50836ZM98.5283 34.0367L65.9243 33.9724L65.7406 11.4527L98.5466 27.121L98.5283 34.0367Z',
  ],
  white: [
    'M12.4906 76.8076L12.4538 69.9653L9.12913 75.5402H7.50352L4.19721 70.1582V76.8168H0.826599V63.9038H3.82984L8.36684 71.3522L12.7936 63.9038H15.7969L15.8336 76.8168H12.4722L12.4906 76.8076Z',
    'M19.9022 63.8946H23.5575V76.8076H19.9022V63.8946Z',
    'M33.2744 73.3727H31.2814V76.8076H27.6261V63.8946H33.5315C34.6979 63.8946 35.7174 64.0874 36.5715 64.4732C37.4348 64.8589 38.0961 65.41 38.5645 66.1355C39.0329 66.8519 39.2625 67.6968 39.2625 68.6704C39.2625 69.6439 39.0421 70.4154 38.6104 71.1134C38.1696 71.8114 37.5542 72.3532 36.7368 72.7482L39.5197 76.8076H35.6072L33.2652 73.3727H33.2744ZM35.0102 67.2652C34.6245 66.9345 34.0642 66.7692 33.3111 66.7692H31.2814V70.5531H33.3111C34.0642 70.5531 34.6245 70.3878 35.0102 70.0664C35.3868 69.7449 35.5796 69.2765 35.5796 68.6704C35.5796 68.0642 35.3868 67.605 35.0102 67.2652Z',
    'M51.4041 74.2911H45.9486L44.9384 76.7984H41.2096L46.913 63.8854H50.5132L56.235 76.7984H52.4327L51.4224 74.2911H51.4041ZM50.3387 71.6001L48.6764 67.4672L47.014 71.6001H50.3387Z',
    'M71.0124 63.8946V76.8076H68.0091L62.3057 69.9286V76.8076H58.7239V63.8946H61.7271L67.4305 70.7736V63.8946H71.0124Z',
    'M75.0718 63.8946H81.1793C82.5936 63.8946 83.8519 64.1609 84.9448 64.6844C86.0377 65.2171 86.8919 65.961 87.4888 66.9345C88.095 67.9081 88.3889 69.0469 88.3889 70.3511C88.3889 71.6552 88.0858 72.7941 87.4888 73.7676C86.8827 74.7411 86.0377 75.4851 84.9448 76.0177C83.8519 76.5504 82.5936 76.8076 81.1793 76.8076H75.0718V63.8946ZM81.0323 73.887C82.1344 73.887 83.0253 73.5747 83.6958 72.9502C84.3662 72.3257 84.6968 71.4532 84.6968 70.3511C84.6968 69.249 84.3662 68.3765 83.6958 67.7519C83.0253 67.1274 82.1344 66.8152 81.0323 66.8152H78.7271V73.8962H81.0323V73.887Z',
    'M100.246 74.2911H94.7902L93.7799 76.7984H90.0511L95.7545 63.8854H99.3548L105.077 76.7984H101.274L100.264 74.2911H100.246ZM99.1803 71.6001L97.5179 67.4672L95.8556 71.6001H99.1803Z',
  ],
};

const NAVY = rgb(.031, .094, .153), GOLD = rgb(.976, .702, .165), WHITE = rgb(1, 1, 1);
const MUTED = rgb(.3, .38, .44), RULE = rgb(.84, .87, .89), PAPER = rgb(.957, .965, .973), AMBER = rgb(1, .965, .87);
const WIDTH = 595, HEIGHT = 842, MARGIN = 42, RIGHT = WIDTH - MARGIN, BOTTOM = 58;
/** Bordes derechos de las columnas de números y ancho del nombre del producto. */
const COLUMNS = { quantity: 356, unit: 452, total: RIGHT - 8, name: 226 };

// Helvetica solo cubre Latin-1. Los espacios duros de los importes se conservan para no partirlos.
const clean = (value: unknown) => String(value ?? '').replace(/\u202f/g, '\u00a0').replace(/[\u2212\u2013\u2014]/g, '-')
  .replace(/[^\x20-\x7e\u00a0-\u00ff]/g, ' ').trim();

function wrap(value: unknown, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of clean(value).split(/ +/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
    if (line) lines.push(line);
    // Una palabra más ancha que la columna se parte: nunca se sale del papel.
    while (font.widthOfTextAtSize(word, size) > width && word.length > 1) {
      let cut = word.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > width) cut--;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  return line ? [...lines, line] : lines;
}

/** El archivo oficial sale solo de la copia emitida: no consulta tarifas ni catálogo. */
export async function renderQuotationPdf(snapshot: QuotationSnapshot, folio: string, issuedAt: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Cotización ${folio}`);
  pdf.setAuthor(COMPANY);
  pdf.setLanguage('es-CO');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const money = (minor: string) => formatMinor(minor, snapshot.minor_unit_scale, snapshot.currency);

  let page!: PDFPage;
  let y = 0;
  const text = (value: unknown, x: number, at: number, size = 9.5, font = regular, color = NAVY) =>
    page.drawText(clean(value), { x, y: at, size, font, color });
  const right = (value: unknown, edge: number, at: number, size = 9.5, font = regular, color = NAVY) =>
    text(value, edge - font.widthOfTextAtSize(clean(value), size), at, size, font, color);
  const rule = (at: number, color = RULE, thickness = .7) =>
    page.drawLine({ start: { x: MARGIN, y: at }, end: { x: RIGHT, y: at }, thickness, color });
  /** Párrafo con salto de línea; deja `y` debajo del texto. */
  const paragraph = (value: string, size = 9, font = regular, color = MUTED) => {
    for (const line of wrap(value, font, size, RIGHT - MARGIN)) { room(size + 4); text(line, MARGIN, y - size, size, font, color); y -= size + 4; }
  };
  const columns = () => {
    text('Producto o trabajo', MARGIN + 8, y - 9, 8, bold, MUTED);
    right('Cantidad', COLUMNS.quantity, y - 9, 8, bold, MUTED);
    right('Valor unitario', COLUMNS.unit, y - 9, 8, bold, MUTED);
    right('Valor', COLUMNS.total, y - 9, 8, bold, MUTED);
    y -= 16;
  };
  function addPage() {
    page = pdf.addPage([WIDTH, HEIGHT]);
    if (pdf.getPageCount() > 1) {
      page.drawRectangle({ x: 0, y: HEIGHT - 8, width: WIDTH, height: 8, color: GOLD });
      y = HEIGHT - 52;
      text(`Cotización ${folio}`, MARGIN, y + 14, 9, bold);
      const [name, more] = wrap(snapshot.project.name, regular, 9, RIGHT - MARGIN - bold.widthOfTextAtSize(clean(`Cotización ${folio}`), 9) - 24);
      right(more ? `${name}...` : name, RIGHT, y + 14, 9, regular, MUTED);
    }
  }
  /** Salta de página si no caben `height` puntos. */
  function room(height: number) {
    if (y - height >= BOTTOM) return false;
    addPage();
    return true;
  }

  addPage();
  page.drawRectangle({ x: 0, y: HEIGHT - 104, width: WIDTH, height: 104, color: NAVY });
  page.drawRectangle({ x: 0, y: HEIGHT - 108, width: WIDTH, height: 4, color: GOLD });
  for (const [paths, color] of [[LOGO.gold, GOLD], [LOGO.white, WHITE]] as const) {
    for (const path of paths) page.drawSvgPath(path, { x: MARGIN, y: HEIGHT - 22, scale: .8, color });
  }
  right(`Cotización ${folio}`, RIGHT, HEIGHT - 44, 16, bold, WHITE);
  right(`Emitida el ${dateLabel(issuedAt)}`, RIGHT, HEIGHT - 62, 9.5, regular, WHITE);
  right(COMPANY, RIGHT, HEIGHT - 80, 8.5, regular, rgb(.79, .84, .87));
  y = HEIGHT - 128;

  if (snapshot.test_prices) {
    page.drawRectangle({ x: MARGIN, y: y - 24, width: RIGHT - MARGIN, height: 24, color: AMBER });
    text(TEST_PRICES_NOTICE, MARGIN + 10, y - 16, 10, bold, rgb(.48, .28, .04));
    y -= 38;
  }

  const facts: [string, string][] = [
    ['Cliente', snapshot.project.client], ['Proyecto', snapshot.project.name],
    ['Ciudad', snapshot.project.city], ['Ejecución prevista', dateLabel(snapshot.project.execution_date)],
    ...(snapshot.advisor ? [['Tu asesor', [snapshot.advisor.name, snapshot.advisor.phone].filter(Boolean).join('\n')] as [string, string]] : []),
  ];
  const half = (RIGHT - MARGIN) / 2;
  for (let i = 0; i < facts.length; i += 2) {
    const cells = facts.slice(i, i + 2).map(([label, value]) => ({ label, lines: (value || 'Sin registrar').split('\n').flatMap(part => wrap(part, bold, 11, half - 16)) }));
    cells.forEach(({ label, lines }, column) => {
      const x = MARGIN + column * half;
      text(label, x, y - 8, 8, regular, MUTED);
      lines.forEach((line, n) => text(line, x, y - 22 - n * 14, 11, bold));
    });
    y -= 22 + Math.max(...cells.map(c => c.lines.length)) * 14;
  }
  y -= 8;

  for (const group of groupLines(snapshot.lines)) {
    const rows = group.lines.map(line => {
      const name = wrap(line.name || line.sku, bold, 9.5, COLUMNS.name);
      const about = [group.closed ? '' : line.target, line.detail, line.sku].filter(Boolean).join(' · ');
      const detail = wrap(about, regular, 8.5, COLUMNS.name);
      return { line, name, detail, height: name.length * 12 + detail.length * 11 + 10 };
    });
    // El título del ambiente nunca queda solo al final de una hoja: va con sus columnas y su primera línea.
    room(46 + rows[0].height);
    page.drawRectangle({ x: MARGIN, y: y - 24, width: RIGHT - MARGIN, height: 24, color: PAPER });
    page.drawRectangle({ x: MARGIN, y: y - 24, width: 3, height: 24, color: GOLD });
    const title = wrap(group.title, bold, 10.5, 230)[0] ?? '';
    text(title, MARGIN + 11, y - 16, 10.5, bold);
    if (group.note) text(group.note, MARGIN + 19 + bold.widthOfTextAtSize(title, 10.5), y - 16, 8.5, regular, MUTED);
    right(money(group.total_minor), COLUMNS.total, y - 16, 10.5, bold);
    y -= 30;
    columns();
    for (const { line, name, detail, height } of rows) {
      if (room(height)) columns();
      rule(y);
      name.forEach((value, n) => text(value, MARGIN + 8, y - 13 - n * 12, 9.5, bold));
      detail.forEach((value, n) => text(value, MARGIN + 8, y - 12 - name.length * 12 - n * 11, 8.5, regular, MUTED));
      if (group.closed) right('Precio cerrado', COLUMNS.unit, y - 13);
      else {
        right(quantityLabel(line), COLUMNS.quantity, y - 13);
        right(formatMinor(line.unit_amount_minor, line.minor_unit_scale, line.currency), COLUMNS.unit, y - 13);
      }
      right(money(line.line_total_minor), COLUMNS.total, y - 13, 9.5, bold);
      y -= height;
    }
    y -= 12;
  }

  const { totals } = snapshot;
  const sums: [string, string][] = showSubtotal(snapshot) ? [['Subtotal', money(totals.subtotal_minor)]] : [];
  if (totals.discount_minor !== '0') sums.push([discountLabel(snapshot), `-${money(totals.discount_minor)}`]);
  if (snapshot.iva?.enabled) sums.push([`IVA del ${decimalLabel(snapshot.iva.rate)} %`, money(totals.iva_minor)]);
  // El total y lo que no incluye van juntos: separarlos en dos hojas se presta a confusión.
  room(sums.length * 16 + 96);
  const left = 300;
  for (const [label, value] of sums) {
    text(label, left, y - 10, 9.5, regular, MUTED);
    right(value, COLUMNS.total, y - 10);
    y -= 16;
  }
  y -= 4;
  page.drawRectangle({ x: left - 10, y: y - 34, width: RIGHT - left + 10, height: 34, color: GOLD });
  text('TOTAL', left, y - 22, 12, bold);
  right(money(totals.total_minor), COLUMNS.total, y - 23, 15, bold);
  y -= 50;
  for (const note of [ivaNote(snapshot), exclusionNote(snapshot)]) if (note) paragraph(note, 9.5, bold, NAVY);
  y -= 4;
  paragraph(validityNote(snapshot));
  paragraph('Los valores dependen de la fecha prevista de ejecución del proyecto.');

  const pages = pdf.getPages();
  pages.forEach((sheet, index) => {
    page = sheet;
    rule(BOTTOM - 14);
    text(COMPANY, MARGIN, BOTTOM - 28, 8, regular, MUTED);
    right(`Página ${index + 1} de ${pages.length}`, RIGHT, BOTTOM - 28, 8, regular, MUTED);
  });
  return pdf.save();
}
