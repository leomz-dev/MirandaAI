"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "../lib/types";
import { dateLabel, roomTitles } from "../lib/types";
import { integrationRequest } from "../lib/integration";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { FormHeading } from "./FormUI";
import { Icon } from "./Icon";
import { Button } from "./Button";
import { finishCount, useProposalRooms } from "../lib/useProposal";
import { ProposalPresentation } from "./ProposalPresentation";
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
  visible,
  saves,
  onRoom,
  area,
}: {
  client: SupabaseClient;
  project: Project;
  /** La sección está abierta: oculta no consulta los ambientes. */
  visible: boolean;
  /** Guardados de acabados en esta sesión: cada uno deja vieja la cotización calculada. */
  saves: number;
  onRoom: (id: string) => void;
  /** Obra gris: metraje del apartamento, que fija el precio cerrado. */
  area?: string;
}) {
  const [discountType, setDiscountType] = useState<DiscountType>("none");
  const [discountValue, setDiscountValue] = useState("");
  const [discountTouched, setDiscountTouched] = useState(false);
  const [ivaEnabled, setIvaEnabled] = useState(false);
  const [ivaRate, setIvaRate] = useState("19");
  const [shown, setShown] = useState<Shown | null>(null);
  const [history, setHistory] = useState<IssuedSummary[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [presenting, setPresenting] = useState<"priced" | "plain" | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const { rooms, signature, failed: roomsFailed, reload: reloadRooms } = useProposalRooms(client, project, visible, saves);
  const titles = roomTitles(project.visits);
  const areaMode = project.projectType === "obra_gris";
  const [message, setMessage] = useState("");

  // Una emisión conserva su clave mientras el contenido no cambie: reintentar
  // tras un fallo de red no duplica la cotización.
  const keyRef = useRef("");
  const resetKey = () => {
    keyRef.current = "";
    setShown(null);
    setPreviewFailed(false);
    setMessage("");
  };

  // Lo calculado deja de valer si cambian los acabados, los ambientes, la ciudad o la fecha.
  const version = `${saves}:${project.revision}:${signature}`;
  const latest = useRef(version);
  const changed = "Cambiaron los datos de la propuesta. Vuelve a presentarla para ver los valores actualizados.";
  useEffect(() => {
    if (latest.current === version) return;
    latest.current = version;
    keyRef.current = "";
    setShown(null);
    setPreviewFailed(false);
    setMessage(presenting === "priced" ? changed : "");
    if (presenting === "priced") setPresenting(null);
  }, [version, presenting]);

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

  const percent = (value: string) => /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100;
  const rate = ivaRate.trim().replace(",", ".");
  const discount = discountValue.trim().replace(",", ".");
  const invalidIva = ivaEnabled && !percent(rate);
  const invalidDiscount = discountType === "percent" ? !percent(discount)
    : discountType === "amount" && !/^\d{1,15}$/.test(discount);

  const showDiscountError = invalidDiscount && (discountTouched || discountValue !== "");

  function requestBody() {
    return {
      project_id: project.id,
      discount:
        discountType === "none"
          ? null
          : { type: discountType, value: discount },
      iva: { enabled: ivaEnabled, rate: percent(rate) ? rate : "0" },
    };
  }

  async function preview() {
    if (busy) return false;
    setBusy(true);
    setMessage("Calculando la cotización con tarifas publicadas…");
    const calculated = latest.current;
    try {
      const snapshot = await integrationRequest<Shown>(
        client,
        "quotations/preview",
        requestBody(),
      );
      if (latest.current !== calculated) {
        setMessage(changed);
        return false;
      }
      setShown(snapshot);
      setPreviewFailed(false);
      setMessage("Cotización calculada con las tarifas publicadas.");
      return true;
    } catch (e) {
      setShown(null);
      setPreviewFailed(true);
      setMessage(errorMessage(e));
      return false;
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

  const priceable = ready && !!project.executionDate && !invalidDiscount && !invalidIva;
  const configured = rooms?.filter(r => finishCount(r)).length ?? 0;
  // Solo hay acabados sin tarifa (p. ej. estucado): no hay importe que calcular todavía.
  const unpricedOnly = configured > 0 && !rooms?.some(r => r.items.length);
  const roomsReady = rooms !== null && configured > 0;
  const canPresent = !busy && rooms !== null && (areaMode || priceable);

  async function present() {
    if (areaMode || unpricedOnly) return setPresenting("plain");
    if (shown || await preview()) {
      setMessage("");
      setPresenting("priced");
    }
  }

  const conditionsSummary = <>
    {discountType === "none" ? "Sin descuento" : invalidDiscount ? (showDiscountError ? "Revisa el descuento" : "Descuento pendiente") :
      discountType === "percent" ? `Descuento del ${discountValue} %` : `Descuento de $ ${Number(discount).toLocaleString("es-CO")}`}
    {", "}{!ivaEnabled ? "sin IVA" : invalidIva ? "revisa el IVA" : `IVA del ${ivaRate} %`}
  </>;

  return (
    <section
      className="form-panel scroll-mt-6"
      id="quote-section"
      tabIndex={-1}
      aria-label="Cotización del proyecto"
    >
      <FormHeading id="quote-heading" context="Cotizaciones" detail="Propuesta" title="Cotización del proyecto">
        <span className="form-status"><Icon name="file" size={18} />
          {history.length ? `${history.length} emitida${history.length > 1 ? "s" : ""}` : "Sin emitir"}
        </span>
      </FormHeading>
      <div className="form-block">
        <ol className="quote-flow">
          <li className="quote-flow-step" data-done={roomsReady || undefined}>
            <div className="quote-flow-head">
              <span className="quote-flow-mark" aria-hidden>{roomsReady ? <Icon name="check" size={18} /> : 1}</span>
              <div>
                <h3>Ambientes de la propuesta</h3>
                <p>{rooms === null ? "Cargando los acabados guardados…" : project.visits.length === 0
                  ? (areaMode ? "Elige un área del plano y sus acabados para empezar." : "Añade un ambiente para seleccionar los materiales.")
                  : `${configured} de ${project.visits.length} ${project.visits.length === 1 ? "ambiente tiene" : "ambientes tienen"} acabados elegidos. Toca uno para ajustarlo.`}</p>
              </div>
            </div>
            {project.visits.length > 0 && <ul className="quote-rooms">
              {project.visits.map(v => {
                const room = rooms?.find(r => r.id === v.id);
                const thumb = room?.photo ?? room?.items.find(i => i.image)?.image ?? null;
                const count = finishCount(room);
                return <li key={v.id}><button className="quote-room" data-empty={!count || undefined} onClick={() => onRoom(v.id)}>
                  <span className="quote-room-thumb">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {thumb ? <img src={thumb} alt="" /> : <Icon name="room" size={26} />}
                  </span>
                  <span className="quote-room-text">
                    <strong>{titles.get(v.id)}</strong>
                    <small>{!v.revision ? "Sin guardar" : rooms === null ? "Cargando…" : count ? `${count} ${count === 1 ? "acabado" : "acabados"}` : "Sin acabados"}</small>
                  </span>
                  <Icon name={count ? "check" : "arrow"} size={18} />
                </button></li>;
              })}
            </ul>}
            {roomsFailed && <p role="alert" className="quote-flow-alert">Falta cargar algún ambiente. <button onClick={reloadRooms}>Reintentar</button></p>}
          </li>

          <li className="quote-flow-step">
            <div className="quote-flow-head">
              <span className="quote-flow-mark" aria-hidden>2</span>
              <div>
                <h3>Condiciones del asesor</h3>
                <p>{areaMode ? "El precio de Obra gris es cerrado por metraje y está en revisión." : <>El cliente solo verá el resultado: {conditionsSummary}.</>}</p>
              </div>
            </div>
            {!ready && (
              <p className="status-note mt-3">
                Guarda el proyecto y sus ambientes en el servidor para habilitar la cotización.
              </p>
            )}
            {ready && !project.executionDate && !areaMode && (
              <p className="status-note mt-3">
                Falta la fecha prevista de ejecución para consultar las tarifas.{" "}
                <button className="font-semibold underline" onClick={() => {
                  const editor = document.querySelector<HTMLDetailsElement>("#project-data-editor");
                  if (editor) editor.open = true;
                  document.getElementById("edit-project-executionDate")?.focus();
                }}>Añadir fecha</button>
              </p>
            )}
            {!areaMode && <details className="quote-conditions">
              <summary>
                <span>Descuento e IVA</span>
                <small>{conditionsSummary}</small>
                <CaretDownIcon size={18} aria-hidden />
              </summary>
              <fieldset disabled={!ready || busy} className="form-grid">
                <legend className="sr-only">Descuento e IVA</legend>
                <div className="form-stack">
                  <div className="form-field">
                    <label htmlFor="discount-type">Descuento</label>
                    <select id="discount-type" value={discountType} onChange={e => {
                      resetKey();
                      setDiscountTouched(false);
                      setDiscountType(e.target.value as DiscountType);
                    }}>
                      <option value="none">Sin descuento</option>
                      <option value="percent">Porcentaje (%)</option>
                      <option value="amount">Monto fijo</option>
                    </select>
                  </div>
                  {discountType !== "none" && (
                    <div className="form-field">
                      <label htmlFor="quote-discount">{discountType === "percent" ? "Valor del descuento (%)" : "Monto del descuento"}</label>
                      <div className="form-affix">
                        <input id="quote-discount" inputMode={discountType === "percent" ? "decimal" : "numeric"}
                          required onBlur={() => setDiscountTouched(true)}
                          aria-invalid={showDiscountError} aria-describedby={showDiscountError ? "discount-error" : undefined}
                          placeholder={discountType === "percent" ? "Ej. 10" : "Ej. 50000"}
                          value={discountValue} maxLength={16} onChange={e => {
                            resetKey();
                            setDiscountValue(e.target.value);
                          }} />
                        <span aria-hidden>{discountType === "percent" ? "%" : "COP"}</span>
                      </div>
                      {showDiscountError && <span id="discount-error" className="form-error">
                        {discountType === "percent" ? "Usa un porcentaje entre 0 y 100 con hasta dos decimales." : "Usa un monto entero en pesos, sin puntos ni comas."}
                      </span>}
                    </div>
                  )}
                </div>
                <div className="form-stack">
                  <div>
                    <span className="form-caption">Impuesto</span>
                    <label className="form-check">
                      <input type="checkbox" checked={ivaEnabled} onChange={e => {
                        resetKey();
                        setIvaEnabled(e.target.checked);
                      }} />
                      Incluir IVA
                    </label>
                  </div>
                  {ivaEnabled && (
                    <div className="form-field">
                      <label htmlFor="quote-iva">Tarifa (%)</label>
                      <div className="form-affix">
                        <input id="quote-iva" inputMode="decimal"
                          aria-invalid={invalidIva} aria-describedby={invalidIva ? "iva-error" : undefined}
                          value={ivaRate} maxLength={6} onChange={e => {
                            resetKey();
                            setIvaRate(e.target.value);
                          }} />
                        <span aria-hidden>%</span>
                      </div>
                      {invalidIva && <span id="iva-error" className="form-error">Usa una tarifa entre 0 y 100 con hasta dos decimales.</span>}
                    </div>
                  )}
                </div>
              </fieldset>
            </details>}
          </li>

          <li className="quote-flow-step quote-flow-present">
            <div className="quote-flow-head">
              <span className="quote-flow-mark" aria-hidden>3</span>
              <div>
                <h3>Presentar al cliente</h3>
                <p>Pantalla completa para la tablet: portada, cada ambiente con sus acabados, el resumen y los próximos pasos.</p>
              </div>
            </div>
            <div className="no-print quote-flow-actions">
              <Button variant="primary" className="quote-present-button" disabled={!canPresent}
                onClick={() => void present()}>
                {busy && !presenting ? "Calculando…" : "Presentar al cliente"} <Icon name="arrow" size={18} />
              </Button>
              {!areaMode && previewFailed && !shown && <Button disabled={busy || rooms === null} onClick={() => setPresenting("plain")}>
                Presentar sin precios
              </Button>}
              {!areaMode && <Button disabled={!priceable || busy} onClick={() => void preview()}>
                Ver documento detallado
              </Button>}
              {shown?.pdf_url && (
                <a href={shown.pdf_url} target="_blank" rel="noopener noreferrer" className="quote-link">Abrir PDF oficial</a>
              )}
              {shown && <Button disabled={busy} onClick={() => window.print()}>Imprimir o guardar PDF</Button>}
            </div>
            {message && !presenting && <p role="status" className="no-print status-note mt-4">{message}</p>}
          </li>
        </ol>

        {historyError && (
          <div role="alert" className="no-print mt-4 flex flex-wrap items-center gap-3 text-sm text-red-800">
            <span>No se pudo consultar el historial de cotizaciones.</span>
            <Button onClick={() => void loadHistory()}>Reintentar</Button>
          </div>
        )}

        {presenting && rooms && <ProposalPresentation project={project} rooms={rooms}
          snapshot={presenting === "priced" ? shown : null}
          area={areaMode ? area ?? "Metraje del apartamento" : undefined}
          folio={shown?.folio} pdfUrl={shown?.pdf_url} busy={busy} message={message}
          onIssue={presenting === "priced" && ready ? () => void issue() : undefined}
          onClose={() => setPresenting(null)} />}
        {shown && !presenting && (
          <div className="mt-6">
            <QuotationDocument snapshot={shown} folio={shown.folio} issuedAt={shown.issued_at} />
          </div>
        )}

        {history.length > 0 && (
          <div className="no-print mt-6">
            <h3 className="text-sm font-semibold">Cotizaciones emitidas</h3>
            <ul className="mt-3 grid gap-2">
              {history.map((item) => (
                <li key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                  <span>
                    <strong>{item.folio}</strong>
                    <span className="ml-2 text-slate-600">{dateLabel(item.issued_at.slice(0, 10))}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    {item.totals && <strong>{formatMinor(item.totals.total_minor, 0, "COP")}</strong>}
                    <Button className="px-3" disabled={busy} onClick={() => void reopen(item.id)}>Reabrir</Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
