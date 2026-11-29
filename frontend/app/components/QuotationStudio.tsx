"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "../lib/types";
import { dateLabel } from "../lib/types";
import { integrationRequest } from "../lib/integration";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { Button } from "./Button";
import {
  QuotationDocument,
  formatMinor,
  type QuotationSnapshot,
} from "./QuotationDocument";

type DiscountType = "none" | "percent" | "amount";
type IssuedSummary = {
  id: string;
  folio: string;
  issued_at: string;
  totals: QuotationSnapshot["totals"] | null;
};
type Shown = QuotationSnapshot & {
  id?: string;
  folio?: string;
  issued_at?: string;
  replayed?: boolean;
  pdf_status?: "pending" | "archived";
  pdf_url?: string | null;
};

const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : "No se pudo completar la operación.";

export function QuotationStudio({
  client,
  project,
  onRoom,
}: {
  client: SupabaseClient;
  project: Project;
  onRoom: (id: string) => void;
}) {
  const [discountType, setDiscountType] = useState<DiscountType>("none");
  const [discountValue, setDiscountValue] = useState("");
  const [ivaEnabled, setIvaEnabled] = useState(false);
  const [ivaRate, setIvaRate] = useState("19");
  const [shown, setShown] = useState<Shown | null>(null);
  const [history, setHistory] = useState<IssuedSummary[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [presenting,setPresenting] = useState(false);
  const [message, setMessage] = useState("");

  // Una emisión conserva su clave mientras el contenido no cambie: reintentar
  // tras un fallo de red no duplica la cotización.
  const keyRef = useRef("");
  const resetKey = () => {
    keyRef.current = "";
    setShown(null);
    setMessage("");
  };

  const loadHistory = useCallback(async () => {
    try {
      const rows = await integrationRequest<IssuedSummary[]>(
        client,
        `quotations?project_id=${project.id}`,
      );
      setHistory(rows);
      setHistoryError(false);
    } catch {
      setHistoryError(true);
    }
  }, [client, project.id]);

  useEffect(() => {
    if (project.revision) void loadHistory();
  }, [loadHistory, project.revision]);

  const ready = Boolean(project.revision) && !project.dirty;

  function requestBody() {
    return {
      project_id: project.id,
      discount:
        discountType === "none"
          ? null
          : { type: discountType, value: discountValue.trim() },
      iva: { enabled: ivaEnabled, rate: (ivaRate.trim() || "0") },
    };
  }

  function invalidInput() {
    if (discountType === "none") return ivaEnabled && !/^\d{1,3}(\.\d{1,2})?$/.test(ivaRate.trim());
    const value = discountValue.trim();
    if (discountType === "percent")
      return !/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) > 100;
    return !/^\d{1,15}$/.test(value);
  }

  async function preview() {
    if (busy) return;
    setBusy(true);
    setMessage("Calculando la cotización con tarifas publicadas…");
    try {
      const snapshot = await integrationRequest<Shown>(
        client,
        "quotations/preview",
        requestBody(),
      );
      setShown(snapshot);
      setMessage("Vista previa calculada. Revisa antes de emitir.");
    } catch (e) {
      setShown(null);
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function issue() {
    if (busy) return;
    setBusy(true);
    setMessage("Emitiendo la cotización…");
    try {
      keyRef.current ||= crypto.randomUUID();
      const result = await integrationRequest<Shown>(
        client,
        "quotations/issue",
        requestBody(),
        undefined,
        { "Idempotency-Key": keyRef.current },
      );
      keyRef.current = "";
      setShown(result);
      setMessage(result.pdf_status === "pending"
        ? `Cotización ${result.folio} emitida. El PDF oficial está pendiente de archivo; al reabrir se reintentará.`
        : result.replayed
          ? `Cotización ${result.folio} ya estaba emitida; no se duplicó.`
          : `Cotización ${result.folio} emitida y archivada.`);
      void loadHistory();
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function reopen(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const snapshot = await integrationRequest<Shown>(
        client,
        `quotations/${id}`,
      );
      setShown(snapshot);
      setMessage(
        `Cotización ${snapshot.folio} reabierta desde su copia guardada.`,
      );
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    "mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100";

  return (
    <section
      className="scroll-mt-6 rounded-xl border border-slate-200 bg-white p-4 md:p-6"
      id="quote-section"
      tabIndex={-1}
      aria-label="Cotización del proyecto"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Cotización del proyecto</h2>
        <span className="rounded-lg bg-slate-100 px-3 py-2 text-sm">
          {history.length
            ? `${history.length} emitida${history.length > 1 ? "s" : ""}`
            : "Sin emitir"}
        </span>
      </div>
      <section className="quote-scope"><h3>Ambientes del proyecto</h3>
        <ul>{project.visits.map(v=><li key={v.id}><button onClick={()=>onRoom(v.id)}><Icon name="room"/>
          <span>{v.space || v.name}</span><Icon name="arrow" size={16}/></button></li>)}</ul>
        {!project.visits.length && <p>Añade un ambiente para seleccionar los materiales.</p>}
      </section>
      {!ready && (
        <p className="status-note mt-4">
          Guarda el proyecto y sus ambientes en el servidor para habilitar la
          cotización.
        </p>
      )}
      {ready && !project.executionDate && (
        <p className="status-note mt-4">
          Falta la fecha prevista de ejecución para consultar las tarifas.{" "}
          <button className="font-semibold underline" onClick={() => {
            const editor = document.querySelector<HTMLDetailsElement>("#project-data-editor");
            if (editor) editor.open = true;
            document.getElementById("edit-project-executionDate")?.focus();
          }}>Añadir fecha</button>
        </p>
      )}

      <details className="quote-conditions"><summary>Condiciones comerciales <small>Descuento e IVA</small></summary>
      <fieldset
        disabled={!ready || busy}
        className="mt-5 grid gap-4 md:grid-cols-3"
      >
        <label className="text-sm font-semibold">
          Descuento
          <select
            value={discountType}
            onChange={(e) => {
              resetKey();
              setDiscountType(e.target.value as DiscountType);
            }}
            className={inputCls}
          >
            <option value="none">Sin descuento</option>
            <option value="percent">Porcentaje (%)</option>
            <option value="amount">Monto fijo</option>
          </select>
        </label>
        {discountType !== "none" && (
          <label className="text-sm font-semibold">
            {discountType === "percent" ? "Valor del descuento (%)" : "Monto del descuento"}
            <input
              inputMode="decimal"
              aria-invalid={invalidInput()}
              value={discountValue}
              maxLength={16}
              onChange={(e) => {
                resetKey();
                setDiscountValue(e.target.value);
              }}
              className={inputCls}
            />
            {invalidInput() && (
              <span className="mt-1 block text-sm font-normal text-red-800">
                {discountType === "percent"
                  ? "Usa un porcentaje entre 0 y 100."
                  : "Usa un monto entero en pesos."}
              </span>
            )}
          </label>
        )}
        <div className="text-sm font-semibold">
          IVA
          <label className="mt-2 flex items-center gap-2 font-normal">
            <input
              type="checkbox"
              checked={ivaEnabled}
              onChange={(e) => {
                resetKey();
                setIvaEnabled(e.target.checked);
              }}
              className="size-5"
            />
            Incluir IVA
          </label>
          {ivaEnabled && (
            <label className="mt-2 block font-normal">
              Tarifa (%)
              <input
                inputMode="decimal"
                aria-invalid={invalidInput()}
                value={ivaRate}
                maxLength={6}
                onChange={(e) => {
                  resetKey();
                  setIvaRate(e.target.value);
                }}
                className={inputCls}
              />
            </label>
          )}
        </div>
      </fieldset>
      </details>

      <div className="no-print mt-4 flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!ready || !project.executionDate || busy || invalidInput()}
          onClick={() => void preview()}
        >
          {busy ? "Calculando…" : "Calcular vista previa"}
        </Button>
        {shown && <Button onClick={()=>setPresenting(true)}>Presentar al cliente <Icon name="arrow" size={16}/></Button>}
        {shown?.pdf_url && (
          <a href={shown.pdf_url} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">
            Abrir PDF oficial
          </a>
        )}
        {shown && (
          <Button disabled={busy} onClick={() => window.print()}>
            Imprimir o guardar PDF
          </Button>
        )}
      </div>

      {message && (
        <p role="status" className="no-print status-note mt-4">
          {message}
        </p>
      )}

      {historyError && (
        <div role="alert" className="no-print mt-4 flex flex-wrap items-center gap-3 text-sm text-red-800">
          <span>No se pudo consultar el historial de cotizaciones.</span>
          <Button onClick={() => void loadHistory()}>Reintentar</Button>
        </div>
      )}

      {shown && presenting && <Dialog wide titleId="present-quote-title" onClose={()=>setPresenting(false)}>
        <div className="quote-tools no-print"><h2 id="present-quote-title">{shown.folio || "Propuesta para revisión"}</h2>
        <Button onClick={()=>setPresenting(false)}>Cerrar</Button></div>
        <QuotationDocument snapshot={shown} folio={shown.folio} issuedAt={shown.issued_at}/>
        <div className="quote-tools no-print">
        {!shown.folio ? <><p>Al emitir se fijan los precios de esta propuesta.</p>
        <Button variant="primary" disabled={busy || !ready} onClick={()=>void issue()}>Emitir cotización</Button></>
        : shown.pdf_url && <a className="quote-link" target="_blank" rel="noreferrer" href={shown.pdf_url}>Abrir PDF oficial</a>}</div>
        <p role="status">{message}</p>
      </Dialog>}
      {shown && !presenting && (
        <div className="mt-6">
          <QuotationDocument
            snapshot={shown}
            folio={shown.folio}
            issuedAt={shown.issued_at}
          />
        </div>
      )}

      {history.length > 0 && (
        <div className="no-print mt-6">
          <h3 className="text-sm font-semibold">Cotizaciones emitidas</h3>
          <ul className="mt-3 grid gap-2">
            {history.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"
              >
                <span>
                  <strong>{item.folio}</strong>
                  <span className="ml-2 text-slate-600">
                    {dateLabel(item.issued_at.slice(0, 10))}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  {item.totals && (
                    <strong>
                      {formatMinor(item.totals.total_minor, 0, "COP")}
                    </strong>
                  )}
                  <Button
                    className="px-3"
                    disabled={busy}
                    onClick={() => void reopen(item.id)}
                  >
                    Reabrir
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
