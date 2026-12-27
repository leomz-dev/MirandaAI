"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { dateLabel, roomTitles, type Project, type Visit } from "../lib/types";
import { errorCode, errorText, integrationRequest, IntegrationError, issueReason, type PricingIssue } from "../lib/integration";
import { finishCount, useProposalRooms, type ProposalRoom } from "../lib/useProposal";
import { hasRoomBackup } from "../lib/room-backup";
import { stable, useCloudDraft } from "../lib/useCloudDraft";
import { decimalLabel, exclusionNote } from "../../../backend/src/quotation-format";
import { roomProgress } from "../../../backend/src/room-progress";
import type { QuotationDiscount, QuotationIva } from "../../../backend/src/quotations";
import { DecimalInput } from "./DecimalInput";
import { Dialog } from "./Dialog";
import { FormHeading } from "./FormUI";
import { Icon } from "./Icon";
import { Button } from "./Button";
import { OfficialPdf } from "./OfficialPdf";
import { ProposalPresentation } from "./ProposalPresentation";
import { QuotationDocument, TEST_PRICES_NOTICE, formatMinor, type QuotationSnapshot } from "./QuotationDocument";

type IssuedSummary = {
  id: string;
  folio: string;
  issued_at: string;
  totals: QuotationSnapshot["totals"] | null;
  test_prices?: boolean;
};
/** `check`: huella de lo calculado, para emitir exactamente lo que se confirmó. */
type Preview = QuotationSnapshot & { check?: string };
type Issued = QuotationSnapshot & { id: string; folio: string; issued_at: string };
/** Descuento e IVA del proyecto: se guardan con él, así que siguen al volver a abrirlo. */
type Terms = { discount: QuotationDiscount | null; iva: QuotationIva };
type Calculation = { key: string; snapshot?: Preview; error?: string; code?: string; issues: PricingIssue[] };

const noTerms: Terms = { discount: null, iva: { enabled: false, rate: "19" } };
const percent = (value: string) => /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100;
const validDiscount = (d: Terms["discount"]) => !d || (d.type === "percent" ? percent(d.value) : /^\d{1,15}$/.test(d.value));
const validTerms = (t: Terms) => validDiscount(t.discount) && percent(t.iva.rate);
const validDay = (value: string) => /^20\d{2}-\d{2}-\d{2}$/.test(value);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const money = (minor: string) => formatMinor(minor, 0, "COP");

const quoteParts = ["project", "lines", "discount", "iva", "validity", "test_prices", "pending", "totals"] as const;
// Sin IVA da igual qué tarifa quedó escrita: el documento es el mismo.
const partOf = (s: QuotationSnapshot, part: typeof quoteParts[number]) => stable(part === "iva" && !s.iva?.enabled ? null : s[part]);
const sameQuote = (a: QuotationSnapshot, b: QuotationSnapshot) => quoteParts.every(part => partOf(a, part) === partOf(b, part));

export function QuotationStudio({ client, userId, project, visible, saves, area, onRoom, onRooms, onExecutionDate }: {
  client: SupabaseClient;
  userId: string;
  project: Project;
  /** La sección está abierta: oculta no consulta los ambientes ni calcula. */
  visible: boolean;
  /** Guardados de acabados en esta sesión: cada uno deja vieja la cotización calculada. */
  saves: number;
  /** Obra gris: metraje del apartamento, que fija el precio cerrado. */
  area?: string;
  onRoom: (id: string) => void;
  /** Lleva al plano o a la lista de ambientes para empezar a elegir. */
  onRooms: () => void;
  onExecutionDate: (date: string) => void;
}) {
  const cloud = useCloudDraft(client, "quotation_terms", project.id, `miranda-quotation-terms:${userId}:${project.id}`,
    noTerms, validTerms, !!project.revision);
  const terms = cloud.value;
  const [discountTouched, setDiscountTouched] = useState(false);
  const { rooms, fresh, signature, failed, reload: reloadRooms } = useProposalRooms(client, project, visible, saves);
  const [calculation, setCalculation] = useState<Calculation | null>(null);
  const [calculating, setCalculating] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [documentOpen, setDocumentOpen] = useState(false);
  const [history, setHistory] = useState<IssuedSummary[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  /** Una cotización emitida que se está consultando. Nunca se mezcla con los datos de hoy. */
  const [viewing, setViewing] = useState<Issued | null>(null);
  const [stage, setStage] = useState<{ rooms: ProposalRoom[]; snapshot: QuotationSnapshot | null } | null>(null);
  const [asking, setAsking] = useState<"priced" | "plain" | null>(null);
  const [issuing, setIssuing] = useState<{ key: string; snapshot: Preview; busy: boolean; error: string } | null>(null);
  const [changed, setChanged] = useState(false);
  const [date, setDate] = useState(project.executionDate ?? "");
  const [dateOpen, setDateOpen] = useState(false);
  const [message, setMessage] = useState("");

  const titles = roomTitles(project.visits);
  const areaMode = project.projectType === "obra_gris";
  const planned = areaMode && !!project.builderUnitId;
  const ready = Boolean(project.revision) && !project.dirty;
  const configured = rooms?.filter(r => finishCount(r)).length ?? 0;
  const goodTerms = validTerms(terms);
  const termsReady = cloud.ready || cloud.dirty;
  const canPrice = ready && !!project.executionDate && !!project.city && goodTerms && termsReady && rooms !== null && (configured > 0 || failed.length > 0);

  // Lo calculado deja de valer si cambian los acabados, los ambientes, la ciudad, la fecha o las condiciones.
  const key = [saves, project.revision, signature, terms.discount?.type, terms.discount?.value, terms.iva.enabled, terms.iva.enabled && terms.iva.rate].join("~");
  const latest = useRef(key);
  latest.current = key;
  // Con datos del proyecto sin guardar, el total en pantalla sería el de antes.
  const current = ready && calculation?.key === key ? calculation : null;
  const snapshot = current?.snapshot ?? null;
  const request = { project_id: project.id, discount: terms.discount, iva: terms.iva.enabled ? terms.iva : null };

  const inFlight = useRef<{ key: string; result: Promise<Preview | null> } | null>(null);
  function calculate(): Promise<Preview | null> {
    if (inFlight.current?.key === key) return inFlight.current.result;
    const wanted = key;
    setCalculating(wanted);
    const result = (async () => {
      try {
        const next = await integrationRequest<Preview>(client, "quotations/preview", request, AbortSignal.timeout(30000));
        if (latest.current !== wanted) return null;
        setCalculation({ key: wanted, snapshot: next, issues: [] });
        return next;
      } catch (e) {
        if (latest.current === wanted) setCalculation({ key: wanted, error: errorText(e, "No se pudieron calcular los valores."), code: errorCode(e),
          issues: e instanceof IntegrationError ? e.issues : [] });
        return null;
      } finally {
        if (inFlight.current?.key === wanted) inFlight.current = null;
        setCalculating(old => old === wanted ? "" : old);
      }
    })();
    inFlight.current = { key: wanted, result };
    return result;
  }
  const calculateRef = useRef(calculate);
  calculateRef.current = calculate;
  // Los valores se calculan solos: así cada ambiente dice qué le falta antes de presentar.
  useEffect(() => {
    if (!visible || !canPrice || current) return;
    const timer = setTimeout(() => void calculateRef.current(), 600);
    return () => clearTimeout(timer);
  }, [visible, canPrice, key, current]);
  useEffect(() => {
    // Al volver a esta sección se calcula otra vez: los precios o los acabados pudieron cambiar en otro equipo.
    if (!visible) setCalculation(null);
  }, [visible]);
  const offline = current?.code === "OFFLINE";
  useEffect(() => {
    if (!offline) return;
    const retry = () => setCalculation(null);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [offline]);

  // Una emisión conserva su clave mientras el contenido no cambie: reintentar
  // tras un fallo de red no duplica la cotización.
  const idempotencyKey = useRef("");
  useEffect(() => { idempotencyKey.current = ""; setMessage(""); }, [key]);
  // Se confirma lo que se ve: si algo cambia con la ventana abierta, se vuelve a empezar.
  useEffect(() => {
    if (!issuing || issuing.busy || (ready && issuing.key === key)) return;
    setIssuing(null);
    setChanged(true);
  }, [issuing, ready, key]);

  const loadHistory = useCallback(async () => {
    try {
      const rows = await integrationRequest<IssuedSummary[]>(client, `quotations?project_id=${project.id}`);
      setHistory([...rows].sort((a, b) => b.issued_at.localeCompare(a.issued_at)));
      setHistoryError(false);
    } catch {
      setHistoryError(true);
    }
  }, [client, project.id]);
  useEffect(() => {
    if (project.revision) void loadHistory();
  }, [loadHistory, project.revision]);
  const newest = history[0]?.id;
  useEffect(() => {
    if (!visible || !newest || issued?.id === newest) return;
    let active = true;
    integrationRequest<Issued>(client, `quotations/${newest}`).then(record => { if (active) setIssued(record); }, () => {});
    return () => { active = false; };
  }, [client, visible, newest, issued?.id]);
  const repeated = issued && snapshot && sameQuote(snapshot, issued) ? issued : null;

  const unsaved = visible ? project.visits.filter(v => !v.revision || v.dirty || hasRoomBackup(userId, v.id)) : [];
  const outdated = project.visits.filter(v => rooms?.some(r => r.id === v.id && r.outdated));
  const warnings = [
    ...unsaved.map(v => `${titles.get(v.id)} tiene cambios sin guardar: se usaría lo último que se guardó.`),
    ...failed.map(id => `${titles.get(id)} no cargó: no aparecería en la presentación.`),
    ...outdated.map(v => `El render de ${titles.get(v.id)} ya no corresponde a los acabados elegidos: no se mostrará.`),
  ];
  const review = unsaved[0] ?? (failed.length ? undefined : outdated[0]);
  const issues = current?.issues ?? [];
  const unpriced = (id: string) => issues.filter(i => i.room_id === id).length + (snapshot?.pending?.filter(p => p.room_id === id).length ?? 0);
  // Un renglón por ambiente y motivo: «Cocina · Mueble alto, Lavaplatos: sin precio para…».
  const reasons = new Map<string, { room?: string; id?: string; code: string; names: string[] }>();
  for (const issue of issues) {
    const group = `${issue.room_id}|${issue.code}`;
    const entry = reasons.get(group) ?? { room: issue.room, id: issue.room_id, code: issue.code, names: [] };
    entry.names.push(issue.name);
    reasons.set(group, entry);
  }

  function roomStatus(visit: Visit): { text: string; tone?: "done" | "alert" } {
    if (failed.includes(visit.id)) return { text: "No cargó", tone: "alert" };
    if (unsaved.includes(visit)) return { text: "Tiene cambios sin guardar", tone: "alert" };
    if (rooms === null) return { text: "Cargando…" };
    const room = rooms.find(r => r.id === visit.id);
    const progress = roomProgress(visit, room?.choices, planned);
    const count = finishCount(room);
    if (!count) return { text: progress.label };
    const missing = unpriced(visit.id);
    return {
      text: [plural(count, "acabado", "acabados"), missing ? `${missing} sin precio` : "",
        progress.missing.length ? `Falta: ${progress.missing.join(", ")}` : ""].filter(Boolean).join(" · "),
      tone: missing ? "alert" : progress.state === "ready" && snapshot ? "done" : undefined,
    };
  }

  const empty = rooms !== null && !configured && !failed.length;
  /** Por qué no se puede presentar con valores. Vacío si se puede. */
  const blocked = rooms === null ? "Cargando los acabados guardados…"
    : empty ? (areaMode ? "Todavía no hay acabados elegidos: empieza por un área del plano." : "Todavía no hay acabados elegidos en ningún ambiente.")
    : !ready ? "Estamos guardando los datos del proyecto. En cuanto termine se calculan los valores."
    : !project.city ? "Falta la ciudad del proyecto. Añádela en «Editar datos del proyecto»."
    : !project.executionDate ? "Para mostrar valores falta la fecha de ejecución: está en el paso 2."
    : !termsReady ? (cloud.loading ? "Consultando el descuento y el IVA guardados…" : cloud.message)
    : !goodTerms ? "Revisa el descuento o el IVA en el paso 2."
    : !fresh ? "Actualizando los acabados…"
    : issues.length ? `Hay ${plural(issues.length, "acabado", "acabados")} sin precio: están en el paso 1.`
    : current?.error ?? "";

  async function present(mode: "priced" | "plain") {
    setAsking(null);
    if (!rooms || !fresh) return;
    if (mode === "plain") return setStage({ rooms, snapshot: null });
    setWaiting(true);
    const next = snapshot ?? await calculate();
    setWaiting(false);
    if (next) setStage({ rooms, snapshot: next });
  }
  const askToPresent = (mode: "priced" | "plain") => warnings.length ? setAsking(mode) : void present(mode);

  async function confirmIssue() {
    // Durante el recálculo conservamos el foco en el botón que abre el diálogo.
    if (waiting) return;
    setMessage("");
    setChanged(false);
    setWaiting(true);
    // Se confirma sobre valores recién calculados, no sobre los que llevan un rato en pantalla.
    const next = await calculate();
    setWaiting(false);
    if (next) setIssuing({ key, snapshot: next, busy: false, error: "" });
  }
  async function issue() {
    if (!issuing || issuing.busy) return;
    setIssuing({ ...issuing, busy: true, error: "" });
    try {
      idempotencyKey.current ||= crypto.randomUUID();
      const result = await integrationRequest<Issued & { replayed?: boolean }>(client, "quotations/issue", { ...request, check: issuing.snapshot.check },
        AbortSignal.timeout(60000), { "Idempotency-Key": idempotencyKey.current });
      idempotencyKey.current = "";
      setIssued(result);
      setHistory(old => [{ id: result.id, folio: result.folio, issued_at: result.issued_at, totals: result.totals, test_prices: result.test_prices },
        ...old.filter(item => item.id !== result.id)]);
      setCalculation({ key, snapshot: result, issues: [] });
      setIssuing(null);
      setMessage(`Cotización ${result.folio} emitida. Ya puedes abrir el PDF y enviárselo al cliente.`);
      void loadHistory();
    } catch (e) {
      if (errorCode(e) === "QUOTATION_CHANGED") {
        // Otro dispositivo cambió algo: se enseñan los valores nuevos y se confirma otra vez.
        idempotencyKey.current = "";
        const next = await calculate();
        setIssuing(old => old && next && { ...old, snapshot: next, busy: false, error: errorText(e) });
        return;
      }
      setIssuing(old => old && { ...old, busy: false, error: errorText(e, "No se pudo emitir la cotización. Inténtalo de nuevo.") });
    }
  }
  async function reopen(id: string) {
    setMessage("");
    setWaiting(true);
    try {
      setViewing(await integrationRequest<Issued>(client, `quotations/${id}`));
      setDocumentOpen(false);
      requestAnimationFrame(() => document.getElementById("issued-quotation")?.scrollIntoView({ block: "start" }));
    } catch (e) {
      setMessage(errorText(e, "No se pudo abrir la cotización."));
    } finally {
      setWaiting(false);
    }
  }

  const { discount, iva } = terms;
  const discountError = !!discount && !validDiscount(discount) && (discountTouched || discount.value !== "");
  const discountText = !discount ? "Sin descuento" : !validDiscount(discount) ? (discountError ? "Revisa el descuento" : "Descuento por completar")
    : discount.type === "percent" ? `Descuento del ${decimalLabel(discount.value)} %` : `Descuento de ${money(discount.value)}`;
  const ivaText = !iva.enabled ? "sin IVA" : percent(iva.rate) ? `IVA del ${decimalLabel(iva.rate)} %` : "revisa el IVA";
  const conditions = `${discountText}, ${ivaText}`;
  const editingDate = !project.executionDate || dateOpen;

  return (
    <section className="form-panel quote-studio scroll-mt-6" id="quote-section" tabIndex={-1} aria-label="Cotización del proyecto">
      <FormHeading id="quote-heading" context="Cotizaciones" detail="Propuesta" title="Cotización del proyecto">
        <span className="form-status"><Icon name="file" size={18} />
          {history.length ? plural(history.length, "emitida", "emitidas") : "Sin emitir"}
        </span>
      </FormHeading>
      <div className="form-block">
        <div className="quote-flow no-print">
          <ol className="quote-setup" aria-label="Preparar la propuesta">
            <li data-done={(!!snapshot && !snapshot.pending?.length && !warnings.length) || undefined}>
              <div className="quote-flow-head">
                <span className="quote-flow-mark" aria-hidden>1</span>
                <h3>Ambientes de la propuesta</h3>
              </div>
              <p>{!project.visits.length || empty ? (areaMode ? "Elige un área del plano y sus acabados para empezar." : "Elige los acabados de un ambiente para empezar.")
                : rooms === null ? "Cargando los acabados guardados…"
                : project.visits.length === 1 ? "Selecciona el ambiente para ajustar los acabados."
                : `${configured} de ${project.visits.length} ambientes con acabados. Selecciona uno para ajustarlo.`}</p>
              {project.visits.length > 0 && <ul className="quote-rooms">
                {project.visits.map(v => {
                  const room = rooms?.find(r => r.id === v.id);
                  const thumb = room?.render ?? room?.photo ?? room?.items.find(i => i.image)?.image ?? null;
                  const status = roomStatus(v);
                  return <li key={v.id}><button className="quote-room" data-tone={status.tone} onClick={() => onRoom(v.id)}>
                    <span className="quote-room-thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {thumb ? <img src={thumb} alt="" /> : <Icon name="room" weight="duotone" size={26} />}
                    </span>
                    <span className="quote-room-text">
                      <strong>{titles.get(v.id)}</strong>
                      <small>{status.text}</small>
                    </span>
                    {status.tone && <Icon name={status.tone === "done" ? "check" : "warning"} size={18} />}
                    <Icon name="arrow" size={18} />
                  </button></li>;
                })}
              </ul>}
              {reasons.size > 0 && <div role="alert" className="quote-issues">
                <strong>Falta el precio de {plural(issues.length, "acabado", "acabados")}</strong>
                <ul>{[...reasons.values()].map(r => <li key={`${r.id}|${r.code}`}>
                  {r.id && project.visits.some(v => v.id === r.id)
                    ? <button onClick={() => onRoom(r.id!)}>{titles.get(r.id)}</button> : <b>{r.room ?? "Todo el apartamento"}</b>}
                  {" · "}{r.names.join(", ")}: {issueReason(r.code)}.
                </li>)}</ul>
              </div>}
              {failed.length > 0 && <p role="alert" className="quote-flow-alert">
                No {failed.length === 1 ? "cargó" : "cargaron"} {failed.map(id => titles.get(id)).join(", ")}. <button onClick={reloadRooms}>Reintentar</button></p>}
            </li>

            <li data-done={(!!project.executionDate && !!project.city && termsReady && goodTerms) || undefined}>
              <div className="quote-flow-head">
                <span className="quote-flow-mark" aria-hidden>2</span>
                <h3>Fecha y condiciones</h3>
              </div>
              <p>Las tarifas dependen de la ciudad y la fecha de ejecución.
                {planned && " Piso, muros, pintura y cielo raso tienen precio cerrado por metraje."}</p>
              {editingDate ? <form className="quote-date" onSubmit={e => {
                e.preventDefault();
                if (!validDay(date)) return;
                onExecutionDate(date);
                setDateOpen(false);
              }}>
                <label className="form-field">Fecha prevista de ejecución
                  <input type="date" required min="2020-01-01" max="2099-12-31" value={date} onChange={e => setDate(e.target.value)} />
                </label>
                <Button type="submit" variant="primary" disabled={!validDay(date)}>{validDay(date) ? "Usar esta fecha" : "Elige una fecha"}</Button>
                {dateOpen && <Button type="button" onClick={() => setDateOpen(false)}>Cancelar</Button>}
              </form> : <div className="quote-schedule">
                <CalendarBlankIcon size={22} weight="duotone" aria-hidden />
                <p>Precios para <strong>{project.city || "ciudad pendiente"}</strong>, <span>con ejecución el <strong>{dateLabel(project.executionDate)}</strong>.</span></p>
                <Button onClick={() => { setDate(project.executionDate ?? ""); setDateOpen(true); }}>Cambiar la fecha</Button>
              </div>}
              <details className="quote-conditions">
                <summary>
                  <span>Descuento e IVA</span>
                  <small>{conditions}</small>
                  <CaretDownIcon size={18} aria-hidden />
                </summary>
                <fieldset disabled={!termsReady} className="form-grid">
                  <legend className="sr-only">Descuento e IVA</legend>
                  <div className="form-stack">
                    <div className="form-field">
                      <label htmlFor="discount-type">Descuento</label>
                      <select id="discount-type" value={discount?.type ?? "none"} onChange={e => {
                        const type = e.target.value;
                        setDiscountTouched(false);
                        cloud.setValue(t => ({ ...t, discount: type === "percent" || type === "amount" ? { type, value: "" } : null }));
                      }}>
                        <option value="none">Sin descuento</option>
                        <option value="percent">Porcentaje (%)</option>
                        <option value="amount">Monto fijo</option>
                      </select>
                    </div>
                    {discount && (
                      <div className="form-field">
                        <label htmlFor="quote-discount">{discount.type === "percent" ? "Valor del descuento (%)" : "Monto del descuento"}</label>
                        <div className="form-affix">
                          {discount.type === "percent"
                            ? <DecimalInput id="quote-discount" key="percent" required maxLength={6} placeholder="Ej. 10" value={discount.value}
                              aria-invalid={discountError} aria-describedby={discountError ? "discount-error" : undefined} onBlur={() => setDiscountTouched(true)}
                              onChange={value => cloud.setValue(t => ({ ...t, discount: { type: "percent", value } }))} />
                            : <input id="quote-discount" key="amount" required maxLength={19} inputMode="numeric" placeholder="Ej. 50.000"
                              aria-invalid={discountError} aria-describedby={discountError ? "discount-error" : undefined} onBlur={() => setDiscountTouched(true)}
                              value={/^\d{1,15}$/.test(discount.value) ? Number(discount.value).toLocaleString("es-CO") : discount.value}
                              onChange={e => { const value = e.target.value.replace(/\D/g, "").slice(0, 15); cloud.setValue(t => ({ ...t, discount: { type: "amount", value } })); }} />}
                          <span aria-hidden>{discount.type === "percent" ? "%" : "COP"}</span>
                        </div>
                        {discountError && <span id="discount-error" className="form-error">
                          {discount.type === "percent" ? "Usa un porcentaje entre 0 y 100 con hasta dos decimales." : "Escribe el monto en pesos."}
                        </span>}
                      </div>
                    )}
                  </div>
                  <div className="form-stack">
                    <div>
                      <span className="form-caption">Impuesto</span>
                      <label className="form-check">
                        <input type="checkbox" checked={iva.enabled}
                          onChange={e => { const enabled = e.target.checked; cloud.setValue(t => ({ ...t, iva: { enabled, rate: percent(t.iva.rate) ? t.iva.rate : "19" } })); }} />
                        Incluir IVA
                      </label>
                    </div>
                    {iva.enabled && (
                      <div className="form-field">
                        <label htmlFor="quote-iva">Tarifa (%)</label>
                        <div className="form-affix">
                          <DecimalInput id="quote-iva" maxLength={6} value={iva.rate}
                            aria-invalid={!percent(iva.rate)} aria-describedby={percent(iva.rate) ? undefined : "iva-error"}
                            onChange={rate => cloud.setValue(t => ({ ...t, iva: { enabled: true, rate } }))} />
                          <span aria-hidden>%</span>
                        </div>
                        {!percent(iva.rate) && <span id="iva-error" className="form-error">Usa una tarifa entre 0 y 100 con hasta dos decimales.</span>}
                      </div>
                    )}
                  </div>
                </fieldset>
              </details>
              {cloud.conflicted ? <div role="alert" className="quote-issues">
                <strong>El descuento o el IVA se cambiaron desde otro dispositivo</strong>
                <div className="quote-flow-actions">
                  <Button onClick={() => void cloud.resolve(true)}>Dejar los de esta pantalla</Button>
                  <Button onClick={() => void cloud.resolve(false)}>Usar los guardados</Button>
                </div>
              </div> : !cloud.loading && !cloud.saving && project.revision && (!termsReady || (cloud.failed && goodTerms)) &&
                <p role="status" className="quote-flow-alert">{cloud.message} <button onClick={() => cloud.ready ? void cloud.save() : cloud.reload()}>Reintentar</button></p>}
            </li>

          </ol>
          <ol className="quote-delivery" start={3} aria-label="Presentar y emitir">
            <li className="quote-flow-present">
              <div className="quote-flow-head">
                <span className="quote-flow-mark" aria-hidden>3</span>
                <h3>Presentar al cliente</h3>
              </div>
              <p>Muestra los ambientes, los acabados y el resumen en pantalla completa.</p>
              <p role="status" className="quote-flow-value">
                {calculating === key ? "Calculando los valores…" : snapshot
                  ? <>Total: <strong>{money(snapshot.totals.total_minor)}</strong>{snapshot.test_prices && <small>{TEST_PRICES_NOTICE}</small>}{exclusionNote(snapshot) && <small>{exclusionNote(snapshot)}</small>}</>
                  : blocked}
                {current?.error && !issues.length && calculating !== key && <button onClick={() => void calculate()}>Volver a calcular</button>}
              </p>
              <div className="quote-flow-actions">
                {empty ? <Button variant="primary" onClick={onRooms}>{areaMode ? "Ir al plano" : "Ir a los ambientes"} <Icon name="arrow" size={18} /></Button> : <>
                  <Button variant="primary" disabled={!!blocked || waiting} onClick={() => askToPresent("priced")}>
                    {waiting ? "Calculando…" : "Presentar al cliente"}
                  </Button>
                  <Button className="quote-plain" disabled={!configured || !fresh} onClick={() => askToPresent("plain")}>Presentar sin precios</Button>
                </>}
              </div>
            </li>

            <li data-done={!!repeated || undefined}>
              <div className="quote-flow-head">
                <span className="quote-flow-mark" aria-hidden>4</span>
                <h3>Emitir la cotización oficial</h3>
              </div>
              <p>{repeated ? `Cotización ${repeated.folio} emitida el ${dateLabel(repeated.issued_at)} con estos mismos datos. Si cambias algo, podrás emitir una nueva.`
                : "Al emitir, se fijan los precios y se genera el PDF con el número de cotización."}</p>
              <div className="quote-flow-actions">
                {snapshot && <Button aria-expanded={documentOpen} onClick={() => { setViewing(null); setDocumentOpen(!documentOpen); }}>
                  <EyeIcon size={18} aria-hidden />{documentOpen ? "Ocultar vista previa" : "Ver el documento"}
                </Button>}
                {repeated ? <OfficialPdf client={client} path={`quotations/${repeated.id}`} variant="primary" />
                  : <Button className="quote-issue" aria-haspopup="dialog" disabled={!snapshot || !!stage}
                      aria-disabled={waiting || undefined} onClick={() => void confirmIssue()}>
                    <Icon name="file" size={18} />
                    {snapshot ? "Emitir cotización" : "Emitir cotización · faltan los valores"}
                  </Button>}
              </div>
              {changed && <p role="status" className="quote-flow-alert">Algo cambió mientras confirmabas. Revisa los valores y vuelve a emitir.</p>}
              {message && <p role="status" className="status-note mt-4">{message}</p>}
            </li>
          </ol>
        </div>

        {documentOpen && snapshot && <div className="mt-6">
          <div className="quote-tools no-print"><h3 className="form-subtitle"><Icon name="file" /> Vista previa del documento</h3><Button onClick={() => window.print()}>Imprimir la vista previa</Button></div>
          <QuotationDocument snapshot={snapshot} />
        </div>}

        {historyError && (
          <div role="alert" className="no-print mt-4 flex flex-wrap items-center gap-3 text-sm text-red-800">
            <span>No se pudieron consultar las cotizaciones emitidas.</span>
            <Button onClick={() => void loadHistory()}>Reintentar</Button>
          </div>
        )}
        {history.length > 0 && (
          <div className="quote-history no-print">
            <h3 className="form-subtitle"><Icon name="clock" /> Cotizaciones emitidas</h3>
            <ul>
              {history.map(item => (
                <li key={item.id}>
                  <span>
                    <strong>{item.folio}</strong>
                    <time dateTime={item.issued_at}>{dateLabel(item.issued_at)}{item.test_prices && " · Precios de prueba"}</time>
                  </span>
                  <span className="flex items-center gap-3">
                    {item.totals && <strong>{money(item.totals.total_minor)}</strong>}
                    <Button aria-label={`Ver la cotización ${item.folio}`} disabled={waiting} onClick={() => void reopen(item.id)}>Ver <Icon name="arrow" size={16} /></Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {viewing && <section id="issued-quotation" className="mt-6 scroll-mt-6" aria-label={`Cotización ${viewing.folio}`}>
          <div className="quote-viewing no-print">
            <p><strong>Estás viendo la cotización {viewing.folio}</strong>, emitida el {dateLabel(viewing.issued_at)}. Muestra lo que se cotizó ese día, no los acabados de hoy.</p>
            <OfficialPdf client={client} path={`quotations/${viewing.id}`} />
            <Button onClick={() => setViewing(null)}>Cerrar</Button>
          </div>
          <QuotationDocument snapshot={viewing} folio={viewing.folio} issuedAt={viewing.issued_at} />
        </section>}

        {stage && <ProposalPresentation project={project} rooms={stage.rooms} snapshot={stage.snapshot}
          area={areaMode ? area ?? "Metraje del apartamento" : undefined} onClose={() => setStage(null)} />}

        {asking && <Dialog titleId="present-warning" onClose={() => setAsking(null)} className="form-dialog quote-dialog">
          <div className="form-editor">
            <FormHeading context="Cotización" detail="Propuesta" id="present-warning" title="Antes de presentar" onClose={() => setAsking(null)} />
            <div className="form-body form-block">
              {warnings.map(text => <p key={text} className="quote-dialog-note"><Icon name="warning" size={18} />{text}</p>)}
            </div>
            <footer className="form-footer">
              <Button onClick={() => {
                setAsking(null);
                if (review) onRoom(review.id); else reloadRooms();
              }}>{review ? `Revisar ${titles.get(review.id)}` : "Volver a cargar"}</Button>
              <Button variant="primary" onClick={() => void present(asking)}>Presentar de todas formas</Button>
            </footer>
          </div>
        </Dialog>}

        {issuing && <Dialog titleId="issue-title" onClose={() => { if (!issuing.busy) setIssuing(null); }} className="form-dialog quote-dialog">
          <div className="form-editor">
            <FormHeading context="Cotización" detail="Emisión" id="issue-title" title="¿Emitir esta cotización?"
              busy={issuing.busy} onClose={() => setIssuing(null)} />
            <div className="form-body form-block">
              <p>Recibirá un número oficial y no se podrá modificar ni borrar.</p>
              <dl>
                <div><dt>Cliente</dt><dd>{issuing.snapshot.project.client}</dd></div>
                <div><dt>Proyecto</dt><dd>{issuing.snapshot.project.name}</dd></div>
                <div><dt>Ejecución prevista</dt><dd>{dateLabel(issuing.snapshot.project.execution_date)}</dd></div>
                <div><dt>Descuento</dt><dd>{discountText}</dd></div>
                <div><dt>IVA</dt><dd>{iva.enabled ? `${decimalLabel(iva.rate)} %, incluido` : "No incluido"}</dd></div>
                <div className="quote-total"><dt>Total</dt><dd>{money(issuing.snapshot.totals.total_minor)}</dd></div>
              </dl>
              {[
                issuing.snapshot.test_prices ? `${TEST_PRICES_NOTICE} El PDF lo dirá.` : "",
                exclusionNote(issuing.snapshot),
                ...unsaved.map(v => `${titles.get(v.id)} tiene cambios sin guardar que no entran en esta cotización.`),
                history[0]?.totals?.total_minor === issuing.snapshot.totals.total_minor ? `Ya emitiste ${history[0].folio} por este mismo valor.` : "",
              ].filter(Boolean).map(text => <p key={text} className="quote-dialog-note"><Icon name="warning" size={18} />{text}</p>)}
              {issuing.error && <p role="alert" className="form-error">{issuing.error}</p>}
            </div>
            <footer className="form-footer">
              <Button disabled={issuing.busy} onClick={() => setIssuing(null)}>Volver</Button>
              <Button variant="primary" disabled={issuing.busy} onClick={() => void issue()}>{issuing.busy ? "Emitiendo…" : "Emitir cotización"}</Button>
            </footer>
          </div>
        </Dialog>}
      </div>
    </section>
  );
}
