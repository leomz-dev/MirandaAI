"use client";

import { useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { areaLabel, savePlanZones, usePlanUrl, type BuilderUnit, type PlanZone } from "../lib/useProjectTypes";
import { labelPoint } from "../lib/plan-geometry";
import type { RoomProgress } from "../../../backend/src/room-progress";
import { Button } from "./Button";
import { Icon } from "./Icon";

/** Áreas habituales de un apartamento de Obra gris y el espacio del catálogo que usan. */
export const zonePresets: { label: string; space: string }[] = [
  { label: "Cocina", space: "Cocina" },
  { label: "Sala", space: "Sala" },
  { label: "Comedor", space: "Comedor" },
  { label: "Zona de labores", space: "Zona de Labores" },
  { label: "Baño principal", space: "Baño" },
  { label: "Baño secundario", space: "Baño" },
  { label: "Alcoba principal", space: "Habitación" },
  { label: "Alcoba 2", space: "Habitación" },
  { label: "Alcoba 3", space: "Habitación" },
];
const spaceOptions = ["Cocina", "Sala", "Comedor", "Zona de Labores", "Baño", "Habitación"];

const toPoints = (points: [number, number][]) => points.map(([x, y]) => `${x},${y}`).join(" ");

/** Lo que hace falta de un metraje para mostrar su plano. */
type PlanUnit = Pick<BuilderUnit, "id" | "area_m2" | "plan_path" | "plan_label">;

function PlanImage({ unit, title, children, labels = [], onPoint }: {
  unit: PlanUnit; title: string; children?: ReactNode; labels?: PlanZone[];
  onPoint?: (point: [number, number]) => void;
}) {
  const { url, failed } = usePlanUrl(unit.plan_path);
  // Proporción real de la imagen: fija el ancho del marco para que las zonas la cubran exactamente.
  const [ratio, setRatio] = useState<number>();
  if (!unit.plan_path) return <p className="builder-plan-empty">Este metraje aún no tiene plano oficial cargado.</p>;
  if (failed) return <p className="builder-plan-empty">No se pudo cargar el plano. Inténtalo de nuevo más tarde.</p>;
  if (!url) return <p className="builder-plan-empty" aria-live="polite">Cargando plano…</p>;
  function click(event: MouseEvent<SVGSVGElement>) {
    if (!onPoint) return;
    const box = event.currentTarget.getBoundingClientRect();
    const round = (n: number) => Math.min(1, Math.max(0, Math.round(n * 10000) / 10000));
    onPoint([round((event.clientX - box.left) / box.width), round((event.clientY - box.top) / box.height)]);
  }
  return (
    <div className={onPoint ? "plan-canvas plan-canvas-drawing" : "plan-canvas"} style={ratio ? { "--plan-ratio": ratio } as CSSProperties : undefined}>
      {/* El enlace es firmado y temporal; next/image no aplica a URLs de Storage privadas. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={title} onLoad={e => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || undefined)} />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" onClick={click} aria-hidden={onPoint ? true : undefined}>
        {children}
      </svg>
      {labels.map(zone => {
        const [x, y] = labelPoint(zone.points);
        return <span key={zone.label} className="plan-zone-label" aria-hidden style={{ left: `${x * 100}%`, top: `${y * 100}%` }}>{zone.label}</span>;
      })}
    </div>
  );
}

/** Plano del apartamento con sus zonas: se elige cada área para configurarla. */
export function PlanCanvas({ unit, projectName, zones, failed, active, progressOf, onSelect, onEdit }: {
  unit: BuilderUnit;
  projectName?: string;
  zones: PlanZone[] | null;
  failed: boolean;
  active?: string;
  progressOf: (label: string) => RoomProgress;
  onSelect: (zone: { label: string; space: string }) => void;
  onEdit?: () => void;
}) {
  const title = `${unit.plan_path ? "Plano " : ""}${projectName ? projectName + " · " : ""}${areaLabel(unit.area_m2)}`;
  const marked = zones?.length ? zones : null;
  const choices = marked ?? zonePresets;
  return (
    <figure className="builder-plan plan-zones" aria-label={title}>
      <PlanImage unit={unit} title={title} labels={marked ?? []}>
        {marked?.map(zone => {
          const { state, label } = progressOf(zone.label);
          return <g key={zone.label} className={`plan-zone${active === zone.label ? " is-active" : state === "ready" ? " is-configured" : state === "started" ? " is-started" : ""}`}>
            <polygon points={toPoints(zone.points)} vectorEffect="non-scaling-stroke"
              onClick={() => onSelect(zone)} role="button" tabIndex={0} aria-label={`Configurar ${zone.label}. ${label}`}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(zone); } }} />
          </g>;
        })}
      </PlanImage>
      <figcaption>
        <strong>{title}</strong>
        {unit.plan_label ? <span> · Referencia de la constructora: {unit.plan_label}</span> : null}
      </figcaption>
      {failed && <p role="alert" className="text-sm text-amber-900">No se pudieron leer las zonas del plano. Puedes elegir el área en la lista.</p>}
      {!marked && !failed && zones && <p className="text-sm text-slate-700">
        {unit.plan_path ? "Las zonas de este plano aún no están marcadas. " : ""}Elige el área en la lista{onEdit ? " o márcalas sobre el plano" : ""}.
      </p>}
      <div role="group" aria-label="Áreas del apartamento" className="plan-zone-list">
        {choices.map(zone => {
          const { state, label } = progressOf(zone.label);
          return <button type="button" key={zone.label} aria-pressed={active === zone.label} onClick={() => onSelect(zone)}>
            {state === "ready" && <Icon name="check" size={16} />}<span>{zone.label}<small>{label}</small></span>
          </button>;
        })}
      </div>
      {onEdit && <Button className="mt-2" onClick={onEdit}><Icon name="ruler" size={16} />{marked ? "Editar zonas del plano" : "Marcar zonas del plano"}</Button>}
    </figure>
  );
}

/** Plano con sus zonas, solo para verlo. */
export function PlanPreview({ unit, projectName, zones }: { unit: PlanUnit; projectName: string; zones: PlanZone[] }) {
  const title = `Plano ${projectName} · ${areaLabel(unit.area_m2)}`;
  return (
    <figure className="builder-plan" aria-label={title}>
      <PlanImage unit={unit} title={title} labels={zones}>
        {zones.map(zone => <g key={zone.label} className="plan-zone"><polygon points={toPoints(zone.points)} vectorEffect="non-scaling-stroke" style={{ pointerEvents: "none" }} /></g>)}
      </PlanImage>
    </figure>
  );
}

/** Editor de administrador: se marcan las zonas una sola vez y quedan para todos los proyectos de ese metraje. */
export function PlanZoneEditor({ unit, projectName, zones, onSaved, onCancel }: {
  unit: PlanUnit;
  projectName?: string;
  zones: PlanZone[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<PlanZone[]>(zones);
  const [points, setPoints] = useState<[number, number][]>([]);
  const firstFree = zonePresets.find(p => !zones.some(z => z.label.toLowerCase() === p.label.toLowerCase())) ?? zonePresets[0];
  const [label, setLabel] = useState(firstFree.label);
  const [space, setSpace] = useState(firstFree.space);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const title = `Plano ${projectName ? projectName + " · " : ""}${areaLabel(unit.area_m2)}`;
  const duplicate = draft.some(z => z.label.trim().toLowerCase() === label.trim().toLowerCase());
  function choosePreset(name: string) {
    const preset = zonePresets.find(p => p.label === name);
    setLabel(name);
    if (preset) setSpace(preset.space);
  }
  function closeZone() {
    if (points.length < 3 || !label.trim() || duplicate) return;
    const next = [...draft, { label: label.trim(), space, points }];
    setDraft(next);
    setPoints([]);
    const free = zonePresets.find(p => !next.some(z => z.label.toLowerCase() === p.label.toLowerCase()));
    if (free) { setLabel(free.label); setSpace(free.space); } else setLabel("");
  }
  async function save() {
    setBusy(true);
    setMessage("");
    const status = await savePlanZones(unit, draft);
    setBusy(false);
    if (status === "saved") { onSaved(); return; }
    setMessage(status === "forbidden" ? "Solo un administrador puede marcar las zonas del plano." :
      status === "plan_changed" ? "Otra persona cambió el plano mientras marcabas estas zonas. Recarga la página para marcarlas sobre el plano nuevo." :
      status === "duplicate_label" ? "Hay dos zonas con el mismo nombre." :
      status === "validation_error" ? "Revisa las zonas: cada una necesita nombre, espacio y al menos 3 puntos." :
      "No se pudieron guardar las zonas. Inténtalo de nuevo.");
  }
  return (
    <section className="form-panel plan-zone-editor" aria-labelledby="plan-zone-editor-heading">
      <h3 id="plan-zone-editor-heading" className="text-lg font-bold">Marcar zonas del plano</h3>
      <p className="text-sm text-slate-700">Elige el área, haz clic en las esquinas sobre el plano y cierra la zona. Se guardan para todos los proyectos de este metraje.</p>
      <div className="plan-zone-editor-tools">
        <label className="form-field">Área
          <select value={zonePresets.some(p => p.label === label) ? label : ""} onChange={e => choosePreset(e.target.value)}>
            <option value="">Otra área…</option>
            {zonePresets.map(p => <option key={p.label} disabled={draft.some(z => z.label.toLowerCase() === p.label.toLowerCase())}>{p.label}</option>)}
          </select>
        </label>
        <label className="form-field">Nombre
          <input value={label} maxLength={60} onChange={e => setLabel(e.target.value)} aria-invalid={duplicate} />
        </label>
        <label className="form-field">Espacio del catálogo
          <select value={space} onChange={e => setSpace(e.target.value)}>
            {spaceOptions.map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>
      {duplicate && <p className="form-error">Ya hay una zona con ese nombre.</p>}
      <PlanImage unit={unit} title={title} labels={draft} onPoint={point => setPoints(old => old.length < 40 ? [...old, point] : old)}>
        {draft.map(zone => <g key={zone.label} className="plan-zone is-configured">
          <polygon points={toPoints(zone.points)} vectorEffect="non-scaling-stroke" />
        </g>)}
        {points.length > 0 && <g className="plan-zone is-active">
          <polyline points={toPoints(points)} vectorEffect="non-scaling-stroke" />
          {points.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={0.005} />)}
        </g>}
      </PlanImage>
      <div className="plan-zone-editor-tools">
        <span className="text-sm" aria-live="polite">{points.length} {points.length === 1 ? "punto" : "puntos"}</span>
        <Button disabled={!points.length} onClick={() => setPoints(old => old.slice(0, -1))}>Deshacer punto</Button>
        <Button variant="primary" disabled={points.length < 3 || !label.trim() || duplicate} onClick={closeZone}>Cerrar zona</Button>
      </div>
      {draft.length > 0 && <ul className="plan-zone-list" aria-label="Zonas marcadas">
        {draft.map(zone => <li key={zone.label}>{zone.label} · {zone.space}
          <button type="button" onClick={() => setDraft(old => old.filter(z => z.label !== zone.label))}>Quitar</button></li>)}
      </ul>}
      {message && <p role="alert" className="form-error">{message}</p>}
      <footer className="form-footer">
        <Button onClick={onCancel} disabled={busy}>Cancelar</Button>
        <Button variant="primary" onClick={() => void save()} disabled={busy || points.length > 0}>{busy ? "Guardando…" : "Guardar zonas"}</Button>
      </footer>
    </section>
  );
}
