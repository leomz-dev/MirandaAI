"use client";
import { dateLabel } from "../lib/types";
import { pendingLabel } from "../../../backend/src/general-prices";

// La cotización impresa se reconstruye siempre desde su copia guardada (snapshot):
// reabrir una emisión no consulta tarifas ni catálogo de nuevo.
export type QuotationLine = {
  product_id: string;
  sku: string;
  name: string;
  target: string;
  quantity: string;
  unit: "unit" | "m2" | "ml";
  unit_amount_minor: string;
  minor_unit_scale: number;
  currency: string;
  line_total_minor: string;
  /** Trabajo general: `finish` por m² del ambiente, `area` por el metraje del apartamento. */
  kind?: "finish" | "area";
  room_id?: string;
  room?: string;
  detail?: string;
};
export type QuotationSnapshot = {
  project: {
    id: string;
    name: string;
    client: string;
    city: string;
    execution_date: string;
  };
  currency: string;
  minor_unit_scale: number;
  lines: QuotationLine[];
  discount: { type: "percent" | "amount"; value: string } | null;
  iva: { enabled: boolean; rate: string } | null;
  transport: {
    city: string;
    amount_minor: string;
    valid_from: string;
    valid_until: string;
  };
  /** Vigencia común de las tarifas usadas, con el último día incluido. */
  validity?: { from: string; until: string };
  test_prices?: boolean;
  /** Acabados elegidos que la cotización no suma todavía. */
  pending?: { room_id: string; room?: string; key: "wall" | "ceiling"; reason: "measures" | "rate" }[];
  totals: {
    subtotal_minor: string;
    discount_minor: string;
    taxable_minor: string;
    iva_minor: string;
    transport_minor: string;
    total_minor: string;
  };
};

export function formatMinor(minor: string, scale: number, currency: string): string {
  const value = Number(minor) / 10 ** scale;
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency,
    minimumFractionDigits: scale,
    maximumFractionDigits: scale,
  }).format(Number.isFinite(value) ? value : 0);
}

export const validityOf = ({ validity, transport }: QuotationSnapshot) =>
  validity ?? { from: transport.valid_from, until: transport.valid_until };
export const TEST_PRICES_NOTICE = "Precios de prueba, sin validez comercial.";

const unitLabel = (unit: QuotationLine["unit"]) =>
  unit === "m2" ? "m²" : unit === "ml" ? "ml" : "Unidad";

export function QuotationDocument({
  snapshot,
  folio,
  issuedAt,
}: {
  snapshot: QuotationSnapshot;
  folio?: string;
  issuedAt?: string;
}) {
  const money = (value: string) =>
    formatMinor(value, snapshot.minor_unit_scale, snapshot.currency);
  const discount = snapshot.totals.discount_minor !== "0";
  const validity = validityOf(snapshot);
  return (
    <article
      className="quote-paper print-area mx-auto w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-900 md:p-8"
      aria-label="Documento de cotización"
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <img src="/studio/logo.svg" className="quote-logo" alt="Miranda Innovación" />
          <p className="text-lg font-bold tracking-tight">
            Miranda Innovación en Ingeniería y Arquitectura S.A.S.
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Propuesta comercial
          </p>
        </div>
        <div className="text-right text-xs">
          <p className="font-semibold">
            {folio ? `Cotización ${folio}` : "Vista previa sin emitir"}
          </p>
          {issuedAt && <p className="mt-1 text-slate-600">{issuedAt.slice(0, 10)}</p>}
        </div>
      </header>
      {snapshot.test_prices && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-950">{TEST_PRICES_NOTICE}</p>}

      <section className="mt-5 grid gap-2 sm:grid-cols-2">
        <p>
          <span className="text-slate-600">Proyecto:</span>{" "}
          <strong>{snapshot.project.name}</strong>
        </p>
        <p>
          <span className="text-slate-600">Cliente:</span>{" "}
          <strong>{snapshot.project.client}</strong>
        </p>
        <p>
          <span className="text-slate-600">Ciudad:</span>{" "}
          <strong>{snapshot.project.city}</strong>
        </p>
        <p>
          <span className="text-slate-600">Ejecución prevista:</span>{" "}
          <strong>{dateLabel(snapshot.project.execution_date)}</strong>
        </p>
      </section>

      <div className="quote-table"><table className="mt-6 w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-300 text-slate-600">
            <th className="py-2 pr-2 font-semibold">Referencia</th>
            <th className="py-2 pr-2 font-semibold">Zona</th>
            <th className="py-2 pr-2 text-right font-semibold">Cantidad</th>
            <th className="py-2 pr-2 text-right font-semibold">Valor unitario</th>
            <th className="py-2 text-right font-semibold">Valor</th>
          </tr>
        </thead>
        <tbody>
          {snapshot.lines.map((line, index) => (
            <tr key={index} className="border-b border-slate-100 align-top">
              <td className="py-2 pr-2">
                <strong>{line.sku || line.name}</strong>
                {(line.sku || line.detail) && <span className="block text-slate-600">{line.sku ? line.name : line.detail}</span>}
              </td>
              <td className="py-2 pr-2">{[line.room, line.target].filter(Boolean).join(" · ") || "—"}</td>
              <td className="py-2 pr-2 text-right">
                {line.kind === "area" ? "—" : `${Number(line.quantity).toLocaleString("es-CO", { maximumFractionDigits: 3 })} ${unitLabel(line.unit)}`}
              </td>
              <td className="py-2 pr-2 text-right">
                {line.kind === "area" ? "Precio cerrado" : formatMinor(line.unit_amount_minor, line.minor_unit_scale, line.currency)}
              </td>
              <td className="py-2 text-right">{money(line.line_total_minor)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>

      <section className="mt-6 ml-auto grid max-w-sm gap-1">
        <p className="flex justify-between">
          <span className="text-slate-600">Subtotal</span>
          <span>{money(snapshot.totals.subtotal_minor)}</span>
        </p>
        {discount && (
          <p className="flex justify-between">
            <span className="text-slate-600">
              Descuento
              {snapshot.discount?.type === "percent"
                ? ` (${snapshot.discount.value}%)`
                : ""}
            </span>
            <span>-{money(snapshot.totals.discount_minor)}</span>
          </p>
        )}
        {discount && (
          <p className="flex justify-between">
            <span className="text-slate-600">Base gravable</span>
            <span>{money(snapshot.totals.taxable_minor)}</span>
          </p>
        )}
        {snapshot.iva?.enabled && (
          <p className="flex justify-between">
            <span className="text-slate-600">IVA ({snapshot.iva.rate}%)</span>
            <span>{money(snapshot.totals.iva_minor)}</span>
          </p>
        )}
        <p className="flex justify-between">
          <span className="text-slate-600">
            Transporte · {snapshot.transport.city}
          </span>
          <span>{money(snapshot.totals.transport_minor)}</span>
        </p>
        <p className="mt-2 flex justify-between border-t border-slate-300 pt-2 text-base font-bold">
          <span>Total</span>
          <span>{money(snapshot.totals.total_minor)}</span>
        </p>
      </section>

      <footer className="mt-6 border-t border-slate-200 pt-4 text-xs text-slate-600">
        <p>
          Precios a todo costo. Tarifas vigentes del{" "}
          {dateLabel(validity.from)} al {dateLabel(validity.until)}. Valores sujetos a la
          fecha prevista de ejecución del proyecto.
        </p>
        {!!snapshot.pending?.length && (
          <p className="mt-1">No incluye {pendingLabel(snapshot.pending)}: su valor está por confirmar.</p>
        )}
        {!folio && (
          <p className="mt-1 font-semibold text-amber-800">
            Vista previa: no emitida.
          </p>
        )}
      </footer>
    </article>
  );
}
