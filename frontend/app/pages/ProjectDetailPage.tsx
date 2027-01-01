"use client";

import { readVisitPosition, rememberVisitPosition } from "../lib/visit-position";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Visit } from "../lib/types";
import { dateLabel, roomSelection, roomTitles, spaces } from "../lib/types";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { roomAreas } from "../lib/room-areas";
import { useSharedFinishes } from "../lib/useSharedFinishes";
import type { Spread } from "../../../backend/src/shared-finishes";
import { byArea, type ChoicesOf } from "../lib/project-progress";
import { roomChoices, roomProgress, type RoomChoices } from "../../../backend/src/room-progress";
import { DecimalInput } from "../components/DecimalInput";
import { FormHeading } from "../components/FormUI";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { RoomConfigurator, type RoomState } from "../components/RoomConfigurator";
import { ImageStudio } from "../components/ImageStudio";
import { QuotationStudio } from "../components/QuotationStudio";
import { projectTypeLabel } from "../../../backend/src/project-scope";
import { areaLabel, useBuilders, usePlanZones } from "../lib/useProjectTypes";
import { PlanCanvas, PlanZoneEditor, zonePresets } from "../components/PlanZones";

type Tool = "measures" | "materials" | "visual";
/** Petición de abrir una pestaña del ambiente. Cada petición es un objeto nuevo. */
export type RoomTask = { tool: Tool };
/** Atiende cada petición una vez. La que ya estaba al montar pertenece a otro ambiente u otro proyecto. */
function useTask(task: RoomTask | undefined, run: (tool: Tool) => void) {
  const seen = useRef(task);
  useEffect(() => {
    if (!task || seen.current === task) return;
    seen.current = task;
    run(task.tool);
  });
}

type Props = {
  client: SupabaseClient;
  userId: string;
  project: Project;
  visit: Visit | null;
  backLabel: string;
  quoteOpen: boolean;
  task?: RoomTask;
  onBack: () => void;
  onSectionChange: (quote: boolean) => void;
  onAddVisit: () => void;
  /** Obra gris: abre (o crea) el ambiente de la zona del plano elegida. */
  onOpenZone: (zone: { label: string; space: string }) => void;
  isAdmin: boolean;
  onSelectVisit: (id: string) => void;
  onUpdateVisit: (patch: Partial<Visit>) => void;
  onUpdateProject: (patch: Partial<Project>) => void;
  /** Lo elegido en cada ambiente, y el aviso de que cambió. */
  choicesOf: ChoicesOf;
  onProgress: (visitId: string, choices: RoomChoices) => void;
  projectEditor: ReactNode;
  persistence: ReactNode;
};

const switchStyle = (active: boolean) =>
  `rounded-lg px-4 py-2 text-sm font-semibold ${active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`;

export function ProjectDetailPage({
  project,
  visit,
  client,
  userId,
  backLabel,
  quoteOpen,
  task,
  onSectionChange,
  onBack,
  onAddVisit,
  onOpenZone,
  isAdmin,
  onSelectVisit,
  onUpdateVisit,
  onUpdateProject,
  choicesOf,
  onProgress,
  projectEditor,
  persistence,
}: Props) {
  useEffect(() => {
    if (visit && !quoteOpen) rememberVisitPosition(`visit-room:${userId}:${project.id}`, visit.id);
  }, [project.id, visit?.id, userId, quoteOpen]);
  const { catalog: builderCatalog, failed: builderFailed } = useBuilders(project.projectType === "obra_gris");
  const builderName = builderCatalog?.builders.find(b => b.id === project.builderId)?.name;
  const builderProjectName = builderCatalog?.projects.find(p => p.id === project.builderProjectId)?.name;
  const builderUnit = builderCatalog?.units.find(u => u.id === project.builderUnitId);
  // Obra gris con metraje: los ambientes son las zonas del plano y no se miden.
  // No depende de que cargue el catálogo de constructoras, para no mostrar medidas un instante.
  const planned = byArea(project);
  const { zones, failed: zonesFailed, reload: reloadZones } = usePlanZones(planned ? project.builderUnitId : null);
  const [editingZones, setEditingZones] = useState(false);
  const [saves, setSaves] = useState(0);
  const applySpread = ({ rooms }: Spread) => Object.entries(rooms).forEach(([id, choices]) => onProgress(id, choices));
  useSharedFinishes({ client, userId, project, open: visit?.id, quoteOpen, onFilled: spread => { applySpread(spread); setSaves(n => n + 1); } });
  const zoneLabels = (zones?.length ? zones : zonePresets).map(z => z.label.toLowerCase());
  const visitFor = (label: string) => project.visits.find(v => v.name.trim().toLowerCase() === label.toLowerCase());
  const titles = roomTitles(project.visits);
  const progressOf = (item?: Visit) => roomProgress(item ?? {}, item ? choicesOf(item) : roomChoices(null), planned);
  // Al elegir un ambiente, la pantalla baja hasta él: queda debajo del plano o de la lista.
  const [target, setTarget] = useState({ id: "", turn: 0 });
  const reveal = (id: string) => setTarget(old => ({ id, turn: old.turn + 1 }));
  useEffect(() => {
    if (!target.turn) return;
    let frame = requestAnimationFrame(() => {
      // Un cuadro después: al volver de la cotización la página también se coloca en el encabezado.
      frame = requestAnimationFrame(() => {
        const element = document.getElementById(target.id);
        element?.focus({ preventScroll: true });
        element?.scrollIntoView({ block: "start" });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  useTask(task, tool => reveal(!planned ? visit ? "room-workspace" : "project-rooms"
    : visit && tool !== "measures" ? "room-workspace" : "project-plan"));
  const openRoom = (id: string) => { onSelectVisit(id); reveal("room-workspace"); };
  const openZone = (zone: { label: string; space: string }) => { onOpenZone(zone); reveal("room-workspace"); };
  /** El ambiente sin terminar que sigue al actual, en el orden del plano o de la lista. */
  function nextRoom(current: Visit) {
    // Sin zonas marcadas no se sabe qué áreas tiene el apartamento: solo cuentan las ya abiertas.
    const marked = planned && zones?.length ? zones : [];
    const listed = marked.length ? otherVisits : project.visits;
    const steps = [
      ...marked.map(zone => ({ visit: visitFor(zone.label), label: zone.label, go: () => openZone(zone) })),
      ...listed.map(item => ({ visit: item as Visit | undefined, label: titles.get(item.id) ?? item.name, go: () => openRoom(item.id) })),
    ];
    const at = steps.findIndex(step => step.visit?.id === current.id);
    return [...steps.slice(at + 1), ...steps.slice(0, Math.max(at, 0))]
      .find(step => ["empty", "started"].includes(progressOf(step.visit).state));
  }
  const otherVisits = planned ? project.visits.filter(v => !zoneLabels.includes(v.name.trim().toLowerCase())) : project.visits;
  return (
    <div className="project-workspace mx-auto max-w-6xl space-y-5 px-4 py-5 md:px-8">
      <header className="visit-heading">
        <button
          onClick={onBack}
          className="mb-2 inline-flex items-center gap-2 text-sm font-semibold text-slate-700"
        >
          <Icon name="back" size={17} /> {backLabel}
        </button>
        <h1
          id="project-heading"
          tabIndex={-1}
          className="scroll-mt-5 focus:outline-none"
        >
          {project.name}
        </h1>
        <p className="mt-2 text-sm text-slate-700">
          {project.projectType ? projectTypeLabel(project.projectType) + " · " : ""}
          {builderName ? `${builderName}${builderProjectName ? " · " + builderProjectName : ""}${builderUnit ? " · " + areaLabel(builderUnit.area_m2) : ""} · ` : ""}{project.client} · {project.city || "Ciudad pendiente"} · Ejecución:{" "}
          {dateLabel(project.executionDate ?? "")}
        </p>
        <details id="project-data-editor" className="mt-2">
          <summary>Editar datos del proyecto <CaretDownIcon size={16} aria-hidden />
          </summary>
          {projectEditor}
        </details>
      </header>
      {persistence}
      <nav
        aria-label="Secciones del proyecto"
        className="flex gap-1 border-b border-slate-200 pb-2"
      >
        <button
          aria-pressed={!quoteOpen}
          className={switchStyle(!quoteOpen)}
          onClick={() => quoteOpen && onSectionChange(false)}
        >
          Ambientes ({project.visits.length})
        </button>
        <button
          aria-pressed={quoteOpen}
          className={switchStyle(quoteOpen)}
          onClick={() => !quoteOpen && onSectionChange(true)}
        >
          Cotización
        </button>
      </nav>
      <section hidden={quoteOpen} aria-label="Visita y ambientes">
        {planned && <section id="project-plan" tabIndex={-1} aria-labelledby="builder-plan-heading" className="builder-plan-section mb-4">
          <h2 id="builder-plan-heading" className="text-xl font-bold">Plano del apartamento</h2>
          <p className="text-sm text-slate-700">Toca un área del plano para elegir sus acabados. Piso, muros, pintura y cielo raso ya están en el precio por metraje{builderUnit ? " de " + areaLabel(builderUnit.area_m2) : ""}; muebles, griferías, luminarias y mesones se cotizan aparte.</p>
          {!builderUnit ? <p className="builder-plan-empty" aria-live="polite">{builderCatalog || builderFailed ? "No se pudo cargar el plano. Recarga la página para intentarlo de nuevo." : "Cargando plano…"}</p> : editingZones && zones ? (
            <PlanZoneEditor unit={builderUnit} projectName={builderProjectName} zones={zones}
              onCancel={() => setEditingZones(false)} onSaved={() => { setEditingZones(false); reloadZones(); }} />
          ) : (
            <PlanCanvas unit={builderUnit} projectName={builderProjectName} zones={zones} failed={zonesFailed}
              active={visit?.name} progressOf={label => progressOf(visitFor(label))} onSelect={openZone}
              onEdit={isAdmin && builderUnit.plan_path && zones ? () => setEditingZones(true) : undefined} />
          )}
        </section>}
        {(!planned || otherVisits.length > 0) && <><div id="project-rooms" tabIndex={-1} className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">{planned ? "Otros ambientes guardados" : "Ambientes del proyecto"}</h2>
          {!planned && <Button onClick={() => { onAddVisit(); reveal("room-workspace"); }}>
            <Icon name="plus" size={16} />
            Añadir ambiente
          </Button>}
        </div>
        <div
          role="group"
          aria-label="Ambientes del proyecto"
          className="flex flex-wrap gap-2"
        >
          {otherVisits.map((item) => (
            <button
              key={item.id}
              aria-pressed={visit?.id === item.id}
              onClick={() => openRoom(item.id)}
              className="visit-room-card"
            >
              <Icon name="room"/>
              <span><strong>{item.space || item.name}</strong><small>{item.space && item.space !== item.name ? item.name + " · " : ""}{progressOf(item).label}</small></span>
            </button>
          ))}
        </div></>}

        {visit ? (
          <RoomWorkspace
            key={visit.id}
            client={client}
            userId={userId}
            project={project}
            visit={visit}
            onUpdateVisit={onUpdateVisit}
            onQuote={() => onSectionChange(true)}
            next={nextRoom(visit)}
            onProgress={onProgress}
            onSpread={applySpread}
            onSaved={() => setSaves(n => n + 1)}
            fixed={planned}
            shown={!quoteOpen}
            task={task}
          />
        ) : (
          <p className="mt-4 text-sm">
            {planned ? "Toca un área del plano para empezar." :
              "Añade el primer ambiente para registrar sus medidas, foto y materiales."}
          </p>
        )}
      </section>
      <div hidden={!quoteOpen}>
        <QuotationStudio key={project.id} client={client} userId={userId} project={project} visible={quoteOpen} saves={saves}
          area={builderUnit ? areaLabel(builderUnit.area_m2) : undefined}
          onRoom={id => { onSectionChange(false); openRoom(id); }}
          onRooms={() => { onSectionChange(false); reveal(planned ? "project-plan" : "project-rooms"); }}
          onExecutionDate={executionDate => onUpdateProject({ executionDate })} />
      </div>
    </div>
  );
}

function RoomWorkspace({
  client,
  userId,
  project,
  visit,
  onUpdateVisit,
  onQuote,
  next,
  onSaved,
  onProgress,
  onSpread,
  fixed,
  shown,
  task,
}: Pick<Props, "client" | "userId" | "project" | "onUpdateVisit" | "onProgress" | "task"> & {
  visit: Visit;
  next?: { label: string; go: () => void };
  onQuote: () => void;
  onSaved: () => void;
  onSpread: (spread: Spread) => void;
  /** Obra gris con metraje: sin paso de medidas, el precio sale del metraje. */
  fixed: boolean;
  /** La cotización no la está tapando. */
  shown: boolean;
}) {
  const positionKey = `visit-task:${userId}:${project.id}:${visit.id}`;
  const [selected, selectTool] = useState<Tool>(() => {
    const last = readVisitPosition(positionKey);
    return last === "materials" || last === "visual" ? last : fixed ? "materials" : "measures";
  });
  function setTool(next: Tool) {
    rememberVisitPosition(positionKey,next);
    selectTool(next);
  }
  useTask(task, tool => { if (!fixed || tool !== "measures") setTool(tool); });
  const [room, setRoom] = useState<RoomState | null>(null);
  const report = useRef((choices: RoomChoices) => onProgress(visit.id, choices)).current;
  const areas = roomAreas(visit);
  const tool = fixed && selected === "measures" ? "materials" : selected;
  return (
    <div id="room-workspace" tabIndex={-1} className="room-workspace mt-5">
      <div
        role="group"
        aria-label="Tareas del ambiente"
        className="room-tasks mb-3 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-2"
      >
        {(
          [
            ["measures", "Medidas y condiciones"],
            ["materials", fixed ? `Acabados de ${visit.name}` : "Foto y materiales"],
            ["visual", "Render con IA"],
          ] as const
        ).filter(([id]) => !fixed || id !== "measures").map(([id, label]) => (
          <button
            key={id}
            aria-pressed={tool === id}
            onClick={() => setTool(id)}
            className={switchStyle(tool === id)}
          >
            {label}
          </button>
        ))}
      </div>
      {!fixed && <section hidden={tool !== "measures"} className="form-panel" aria-labelledby="measures-heading">
        <FormHeading context="Visita" detail="Medición" id="measures-heading" title={`Medidas de ${visit.space || visit.name}`}>
          <dl className="measure-total" aria-live="polite">
            <div><dt>Piso</dt><dd>{areas.Piso ? areas.Piso.toLocaleString("es-CO") + " m²" : "—"}</dd></div>
            <div><dt>Muros brutos</dt><dd>{areas.Paredes ? areas.Paredes.toLocaleString("es-CO") + " m²" : "—"}</dd></div>
          </dl>
        </FormHeading>
        <div className="form-block form-stack">
          <label className="form-field">
            Espacio a intervenir <span aria-hidden className="form-required">*</span>
            <select
              required
              value={roomSelection(visit.space)}
              onChange={(e) => onUpdateVisit({ space: e.target.value })}
            >
              <option value="">{visit.space && !roomSelection(visit.space) ? "Selecciona un ambiente principal" : "Selecciona un espacio"}</option>
              {spaces.map(space => <option key={space}>{space}</option>)}
            </select>
            {visit.space && !roomSelection(visit.space) && (
              <small className="form-help">Ambiente guardado · {visit.space}</small>
            )}
          </label>
          <fieldset>
            <legend className="form-subtitle"><Icon name="ruler" /> Dimensiones</legend>
            <div className="measure-grid">
              {([["Ancho", "width"], ["Largo", "length"], ["Altura del muro", "wallHeight"]] as const).map(([label, key]) => {
                const invalid = visit[key] !== "" && !(Number(visit[key]) > 0);
                return (
                  <label key={key} className="form-field">
                    {label}
                    <span className="form-affix">
                      <DecimalInput
                        aria-invalid={invalid} aria-describedby={invalid ? `measure-${key}` : undefined}
                        placeholder="0,00" value={visit[key]}
                        onChange={value => onUpdateVisit({ [key]: value })}
                        aria-label={`${label} del espacio en metros`} />
                      <span aria-hidden>m</span>
                    </span>
                    {invalid && <span id={`measure-${key}`} className="form-error">La medida debe ser mayor que cero.</span>}
                  </label>
                );
              })}
            </div>
            <p className="form-help">Usamos estas medidas para calcular el piso y los cuatro muros sin descontar puertas ni ventanas.</p>
          </fieldset>
        </div>
        <div className="form-block">
          <h3 className="form-subtitle"><Icon name="room" /> Condiciones del espacio</h3>
          {([
            ["Puntos hidráulicos existentes", "plumbing", ["Sí", "No", "Modificar"]],
            ["Estado del piso actual", "floor", ["Bueno", "Demoler", "Sobreponer"]],
            ["Iluminación dominante", "lighting", ["Natural", "Cálida", "Fría"]],
          ] as const).map(([label, key, options]) => (
            <fieldset key={key} className="measure-options">
              <legend className="form-caption">{label} <span aria-hidden className="form-required">*</span></legend>
              <div>
                {options.map(option => (
                  <button type="button" key={option} aria-pressed={visit[key] === option}
                    onClick={() => onUpdateVisit({ [key]: option })}>
                    {visit[key] === option && <Icon name="check" size={16} />}{option}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          <p className="form-help"><span className="form-required">*</span> Datos necesarios para completar la visita.</p>
        </div>
        <footer className="form-footer">
          <Button variant="primary" onClick={() => {
            setTool("materials");
            requestAnimationFrame(() =>
              document.getElementById("room-materials-heading")?.focus(),
            );
          }}>
            Continuar con foto y materiales <Icon name="arrow" size={16} />
          </Button>
        </footer>
      </section>}
      <div hidden={tool !== "materials"}>
        <RoomConfigurator
          visible={tool === "materials"}
          client={client}
          userId={userId}
          project={project}
          visit={visit}
          next={next}
          onQuote={onQuote}
          onState={setRoom}
          onSaved={onSaved}
          onProgress={report}
          onSpread={onSpread}
        />
      </div>
      <div hidden={tool !== "visual"}>
        <ImageStudio
          client={client}
          userId={userId}
          visit={visit}
          room={room}
          visible={shown && tool === "visual"}
          unitId={fixed ? project.builderUnitId : undefined}
          onMaterials={() => setTool("materials")}
        />
      </div>
    </div>
  );
}
