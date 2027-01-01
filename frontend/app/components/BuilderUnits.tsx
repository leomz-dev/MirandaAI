"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BaseFinishPrices } from "./BaseFinishPrices";
import { BuilderUnitEditor, unitsPath } from "./BuilderUnitEditor";
import { Button } from "./Button";
import { SearchField } from "./FormUI";
import { Icon } from "./Icon";
import { PlanPreview, PlanZoneEditor } from "./PlanZones";
import { canPublish, groupUnits, inWords, missingCities, stateLabel, stateLabels, unitPending, type ManagedUnit } from "../lib/builder-units";
import { errorText, integrationRequest, outcomeText } from "../lib/integration";
import { areaLabel, refreshBuilders, usePlanZones } from "../lib/useProjectTypes";
import styles from "./BuilderUnits.module.css";

type Action = "publish" | "retire" | "discard";
const nameOf = (unit: ManagedUnit) => `${unit.project} · ${areaLabel(unit.area_m2)}`;
function startAt(heading: HTMLElement | null) {
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "center" });
}
const uses = (count: number) => count === 1 ? "Lo usa 1 proyecto de cliente." : `Lo usan ${count} proyectos de clientes.`;

/** Constructoras, proyectos y metrajes de Obra gris: se crean y se corrigen aquí, y el equipo los elige al publicarlos. */
export function BuilderUnits({ client, onClose }: { client: SupabaseClient; onClose: () => void }) {
  const [units, setUnits] = useState<ManagedUnit[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const open = units?.find((unit) => unit.id === openId);

  const load = useCallback(async () => {
    const { units } = await integrationRequest<{ units: ManagedUnit[] }>(client, unitsPath);
    setUnits(units);
    return units;
  }, [client]);
  const start = useCallback(() => {
    setLoadError("");
    load().catch((e) => setLoadError(errorText(e, "No se pudieron consultar los proyectos.")));
  }, [load]);
  useEffect(start, [start]);

  // Al entrar, y al pasar de la lista a un metraje, se empieza por el título.
  useEffect(() => startAt(heading.current), [openId]);

  /** Algo cambió para el equipo: la ventana de crear un proyecto vuelve a leer su lista. */
  async function changed(note: string) {
    refreshBuilders();
    setMessage(note);
    await load().catch(() => {});
  }

  if (open) return (
    <UnitDetail key={open.id} client={client} unit={open} units={units!} message={message} heading={heading}
      onBack={() => { setOpenId(null); setMessage(""); }} onChanged={changed} load={load}
      onGone={(note) => { setOpenId(null); void changed(note); }} />
  );

  const groups = groupUnits(units ?? [], query);
  return (
    <section className={styles.page} aria-labelledby="units-title">
      <header className={styles.heading}>
        <div>
          <button type="button" className={styles.back} onClick={onClose}><Icon name="back" size={17} /> Volver al catálogo</button>
          <h1 id="units-title" ref={heading} tabIndex={-1}>Proyectos de obra gris</h1>
          <p>Aquí se crean los apartamentos de constructora con su plano, sus zonas y su precio. Cuando los publicas, todo el equipo puede elegirlos al crear un proyecto de Obra gris.</p>
        </div>
        <Button variant="primary" disabled={!units} onClick={() => { setMessage(""); setCreating(true); }}>
          <Icon name="plus" size={18} /> Nuevo proyecto
        </Button>
      </header>
      {message && <p role="status" className="status-note">{message}</p>}
      {loadError ? <div role="alert" className="status-note">{loadError} <Button className="ml-3" onClick={start}>Reintentar</Button></div>
        : !units ? <p role="status">Consultando los proyectos…</p>
        : <>
          <SearchField label="Buscar constructora o proyecto" maxLength={120} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nombre o metraje" />
          {!groups.length && <p role="status" className="status-note">{query.trim() ? "No hay proyectos con ese nombre o metraje." : "Todavía no hay proyectos. Crea el primero."}</p>}
          {groups.map(({ builder, units }) => (
            <section key={builder} className={styles.group} aria-label={builder}>
              <h2>{builder}</h2>
              <ul>{units.map((unit) => (
                <li key={unit.id}>
                  <button type="button" onClick={() => { setMessage(""); setOpenId(unit.id); }}>
                    <span><strong>{nameOf(unit)}</strong><small data-state={unit.state} data-pending={unitPending(unit).length > 0 || undefined}>{stateLabel(unit)}</small></span>
                    <Icon name="arrow" size={18} />
                  </button>
                </li>
              ))}</ul>
            </section>
          ))}
        </>}
      {creating && units && <BuilderUnitEditor client={client} units={units}
        // Un intento sin respuesta pudo quedar guardado: la lista lo muestra.
        onClose={() => { setCreating(false); void load().catch(() => {}); }}
        onSaved={(unit) => {
          setCreating(false);
          setUnits([...units.filter((u) => u.id !== unit.id), unit]);
          setOpenId(unit.id);
          void changed(unit.plan_path ? "Guardado en revisión. Ahora marca las zonas del plano." : "Guardado en revisión. Cuando tengas el plano, súbelo aquí.");
        }} />}
    </section>
  );
}

function UnitDetail({ client, unit, units, message, heading, onBack, onChanged, onGone, load }: {
  client: SupabaseClient;
  unit: ManagedUnit;
  units: ManagedUnit[];
  message: string;
  heading: React.RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  onChanged: (note: string) => Promise<void>;
  onGone: (note: string) => void;
  load: () => Promise<ManagedUnit[]>;
}) {
  const { zones, failed, reload } = usePlanZones(unit.id);
  const [editing, setEditing] = useState(false);
  const [marking, setMarking] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [confirming, setConfirming] = useState<Exclude<Action, "publish"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const missing = missingCities(unit);
  // Al volver del editor de zonas.
  useEffect(() => { if (!marking) startAt(heading.current); }, [marking, heading]);
  const priced = !missing.length;
  const area = areaLabel(unit.area_m2);
  const name = nameOf(unit);

  async function act(action: Action) {
    setBusy(true);
    setError("");
    const wanted = action === "publish" ? "published" : "retired";
    const done = action === "publish" ? `${name} está publicado: todo el equipo puede elegirlo al crear un proyecto de Obra gris.`
      : `${name} ya no se ofrece al crear un proyecto. Los que ya lo tenían siguen igual.`;
    try {
      await integrationRequest(client, `${unitsPath}/state`, { id: unit.id, action }, AbortSignal.timeout(20000));
      if (action === "discard") return onGone(`${name} se eliminó.`);
      await onChanged(done);
    } catch (e) {
      // Pudo hacerse sin que llegara la respuesta: se mira cómo quedó.
      const list = await load().catch(() => null);
      const latest = list?.find((u) => u.id === unit.id);
      if (list && (action === "discard" ? !latest : latest?.state === wanted)) {
        if (action === "discard") return onGone(`${name} se eliminó.`);
        await onChanged(done);
      } else if (list && !latest) return onGone(`${name} ya no está en la lista: otra persona lo eliminó.`);
      else setError(outcomeText(e, "No hubo respuesta y no sabemos si el cambio se hizo. Vuelve a intentarlo."));
    }
    setConfirming(null);
    setBusy(false);
  }

  if (marking && zones && unit.plan_path) return (
    <section className={styles.page}>
      <PlanZoneEditor unit={unit} projectName={unit.project} zones={zones} onCancel={() => setMarking(false)}
        onSaved={() => { setMarking(false); reload(); void onChanged("Zonas guardadas."); }} />
    </section>
  );

  return (
    <section className={styles.page} aria-labelledby="unit-heading">
      <header className={styles.heading}>
        <div>
          <button type="button" className={styles.back} onClick={onBack}><Icon name="back" size={17} /> Todos los proyectos</button>
          <h1 id="unit-heading" ref={heading} tabIndex={-1}>{name}</h1>
          <p>{unit.builder} · <strong>{stateLabels[unit.state]}</strong>{unit.projects ? ` · ${uses(unit.projects)}` : ""}</p>
        </div>
      </header>
      {message && <p role="status" className="status-note">{message}</p>}
      <div className={styles.detail}>
        <PlanPreview unit={unit} projectName={unit.project} zones={zones ?? []} />
        <div>
          <ol className={styles.steps}>
            <Step done={!!unit.plan_path} title="Datos y plano"
              text={unit.plan_path ? unit.plan_label ? `Referencia: ${unit.plan_label}` : "Plano cargado." : "Falta subir el plano."}>
              <Button onClick={() => setEditing(true)}>Editar datos y plano</Button>
            </Step>
            <Step done={unit.zones > 0} title="Zonas del plano"
              text={failed ? "No se pudieron leer las zonas." : zones?.length ? `${inWords(zones.map((zone) => zone.label))}.`
                : unit.plan_path ? "Marca la cocina, la sala, los baños y las alcobas sobre el plano." : "Se marcan cuando haya plano."}>
              {failed ? <Button onClick={reload}>Reintentar</Button>
                : <Button disabled={!unit.plan_path || !zones} onClick={() => setMarking(true)}>{zones?.length ? "Editar zonas" : "Marcar zonas"}</Button>}
            </Step>
            <Step done={priced} title={`Precios de ${area}`}
              text={priced ? "Con precio en todas las ciudades." : unit.priced_cities.length ? `Faltan en ${inWords(missing)}.`
                : `Aún no hay precios para ${area}.`}>
              <Button onClick={() => setPricing(true)}>{unit.priced_cities.length ? "Revisar precios" : "Poner precios"}</Button>
            </Step>
          </ol>
          <div className={styles.publish}>
            {error && <p role="alert" className="form-error">{error}</p>}
            {unit.state !== "published" && <>
              <p>{unit.state === "retired" ? "Está retirado: no se ofrece al crear un proyecto."
                : canPublish(unit) ? priced ? "Todo listo para que el equipo lo use." : "Ya se puede publicar. Sin precios, el equipo lo puede elegir pero no cotizar." : `Para publicarlo falta: ${inWords([...(unit.plan_path ? [] : ["el plano"]), ...(unit.zones ? [] : ["marcar las zonas"])])}.`}</p>
              <Button variant="primary" disabled={busy || !canPublish(unit)} onClick={() => void act("publish")}>
                {busy && !confirming ? "Publicando…" : unit.state === "retired" ? "Volver a publicar" : "Publicar"}
              </Button>
            </>}
            {unit.state !== "retired" && (confirming ? <div role="group" aria-label={confirming === "retire" ? "Confirmar retiro" : "Confirmar eliminación"}>
              <p>{confirming === "retire"
                ? `Dejará de ofrecerse al crear un proyecto.${unit.projects ? ` ${uses(unit.projects)} Siguen igual.` : ""} Puedes volver a publicarlo.`
                : "Se borra este borrador con sus zonas. No se puede deshacer. Los precios del metraje se conservan."}</p>
              <div className={styles.confirm}>
                <Button autoFocus disabled={busy} onClick={() => setConfirming(null)}>Cancelar</Button>
                <Button className={styles.danger} disabled={busy} onClick={() => void act(confirming)}>
                  {confirming === "retire" ? busy ? "Retirando…" : "Sí, retirar" : busy ? "Eliminando…" : "Sí, eliminar"}
                </Button>
              </div>
            </div> : <button type="button" className={styles.quiet} disabled={busy} onClick={() => { setError(""); setConfirming(unit.state === "review" ? "discard" : "retire"); }}>
              {unit.state === "review" ? "Eliminar borrador" : "Retirar de la lista"}
            </button>)}
          </div>
        </div>
      </div>
      {editing && <BuilderUnitEditor client={client} units={units} unit={unit}
        onClose={() => { setEditing(false); void load().catch(() => {}); }}
        onSaved={(saved) => {
          setEditing(false);
          const replaced = saved.plan_path !== unit.plan_path;
          if (replaced) reload();
          void onChanged(replaced ? "Plano guardado. Marca las zonas sobre el plano nuevo." : "Datos guardados.");
        }} />}
      {pricing && <BaseFinishPrices client={client} area={unit.area_m2} onClose={() => { setPricing(false); void load().catch(() => {}); }} />}
    </section>
  );
}

function Step({ done, title, text, children }: { done: boolean; title: string; text: string; children: ReactNode }) {
  return (
    <li data-done={done || undefined}>
      <div>
        <h2>{title}{done && <><Icon name="check" size={18} /><span className="sr-only">Listo</span></>}</h2>
        <p>{text}</p>
      </div>
      {children}
    </li>
  );
}
