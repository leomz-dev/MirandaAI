"use client";
/* eslint-disable @next/next/no-img-element -- logotipo vectorial, sin optimizador de Next. */
import type { QuotationLine, QuotationSnapshot } from "../../../backend/src/quotations";
import {
  COMPANY, TEST_PRICES_NOTICE, dateLabel, decimalLabel, discountLabel, exclusionNote,
  formatMinor, groupLines, ivaNote, quantityLabel, showSubtotal, validityNote,
} from "../../../backend/src/quotation-format";

export type { QuotationLine, QuotationSnapshot };
export { TEST_PRICES_NOTICE, formatMinor };

// La cotización impresa se reconstruye siempre desde su copia guardada (snapshot):
// reabrir una emisión no consulta tarifas ni catálogo de nuevo. El PDF oficial usa los mismos textos.
export function QuotationDocument({ snapshot, folio, issuedAt }: {
  snapshot: QuotationSnapshot;
  folio?: string;
  issuedAt?: string;
}) {
  const { totals, project } = snapshot;
  const money = (value: string) => formatMinor(value, snapshot.minor_unit_scale, snapshot.currency);
  const discount = totals.discount_minor !== "0";
  const excluded = exclusionNote(snapshot);
  return (
    <article className="quote-paper print-area" aria-label="Documento de cotización">
      <header className="quote-paper-head">
        <img src="/studio/logo.svg" alt="Miranda Innovación" />
        <div>
          <strong>{folio ? `Cotización ${folio}` : "Vista previa sin emitir"}</strong>
          {issuedAt && <span>Emitida el {dateLabel(issuedAt)}</span>}
          <small>{COMPANY}</small>
        </div>
      </header>
      <div className="quote-paper-body">
        {snapshot.test_prices && <p className="quote-paper-test">{TEST_PRICES_NOTICE}</p>}
        <dl className="quote-paper-data">
          <div><dt>Cliente</dt><dd>{project.client}</dd></div>
          <div><dt>Proyecto</dt><dd>{project.name}</dd></div>
          <div><dt>Ciudad</dt><dd>{project.city}</dd></div>
          <div><dt>Ejecución prevista</dt><dd>{dateLabel(project.execution_date)}</dd></div>
          {snapshot.advisor && <div><dt>Tu asesor</dt><dd>{snapshot.advisor.name}</dd>{snapshot.advisor.phone && <dd>{snapshot.advisor.phone}</dd>}</div>}
        </dl>

        {groupLines(snapshot.lines).map(group => (
          <section key={group.key} className="quote-group" aria-label={group.title}>
            <header>
              <h3>{group.title}</h3>
              {group.note && <small>{group.note}</small>}
              <strong>{money(group.total_minor)}</strong>
            </header>
            <table>
              <thead>
                <tr><th>Producto o trabajo</th><th>Cantidad</th><th>Valor unitario</th><th>Valor</th></tr>
              </thead>
              <tbody>
                {group.lines.map((line, index) => (
                  <tr key={index}>
                    <td>
                      <strong>{line.name}</strong>
                      <small>{[group.closed ? "" : line.target, line.detail, line.sku].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td data-label="Cantidad">{group.closed ? "" : quantityLabel(line)}</td>
                    <td data-label="Valor unitario">{group.closed ? "Precio cerrado" : formatMinor(line.unit_amount_minor, line.minor_unit_scale, line.currency)}</td>
                    <td data-label="Valor">{money(line.line_total_minor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}

        <section className="quote-totals" aria-label="Totales">
          <dl>
            {showSubtotal(snapshot) && <div><dt>Subtotal</dt><dd>{money(totals.subtotal_minor)}</dd></div>}
            {discount && <div><dt>{discountLabel(snapshot)}</dt><dd>−{money(totals.discount_minor)}</dd></div>}
            {snapshot.iva?.enabled && <div><dt>IVA del {decimalLabel(snapshot.iva.rate)} %</dt><dd>{money(totals.iva_minor)}</dd></div>}
            <div className="quote-total"><dt>Total</dt><dd>{money(totals.total_minor)}</dd></div>
          </dl>
          <p>{ivaNote(snapshot)}</p>
          {excluded && <p>{excluded}</p>}
        </section>

        <footer>
          <p>{validityNote(snapshot)} Los valores dependen de la fecha prevista de ejecución del proyecto.</p>
          {!folio && <p>Vista previa: todavía no es una cotización oficial.</p>}
        </footer>
      </div>
    </article>
  );
}
