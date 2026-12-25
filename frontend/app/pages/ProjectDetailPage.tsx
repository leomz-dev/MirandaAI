"use client";

import { measureStatus, readVisitPosition, rememberVisitPosition } from "../lib/visit-position";
import { useEffect, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Visit } from "../lib/types";
import { dateLabel, roomSelection, spaces } from "../lib/types";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { roomAreas } from "../lib/room-areas";
import { FormHeading } from "../components/FormUI";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { RoomConfigurator, type RoomState } from "../components/RoomConfigurator";
import { ImageStudio } from "../components/ImageStudio";
import { QuotationStudio } from "../components/QuotationStudio";
import { projectTypeLabel } from "../../../backend/src/project-scope";
import { areaLabel, useBuilders, usePlanZones } from "../lib/useProjectTypes";
import { PlanCanvas, PlanZoneEditor, zonePresets } from "../components/PlanZones";

type Props = {
  client: SupabaseClient;
  userId: string;
  project: Project;
  visit: Visit | null;
  backLabel: string;
  quoteOpen: boolean;
  onBack: () => void;
  onSectionChange: (quote: boolean) => void;
  onAddVisit: () => void;
  /** Obra gris: abre (o crea) el ambiente de la zona del plano elegida. */
  onOpenZone: (zone: { label: string; space: string }) => void;
  isAdmin: boolean;
  onSelectVisit: (id: string) => void;
  onUpdateVisit: (patch: Partial<Visit>) => void;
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
  onSectionChange,
  onBack,
  onAddVisit,
  onOpenZone,
  isAdmin,
  onSelectVisit,
  onUpdateVisit,
  projectEditor,
  persistence,
}: Props) {
  useEffect(() => {
    if (visit && !quoteOpen) rememberVisitPosition(`visit-room:${userId}:${project.id}`, visit.id);
  }, [project.id, visit?.id, userId, quoteOpen]);
  const { catalog: builderCatalog } = useBuilders(project.projectType === "obra_gris");
  const builderName = builderCatalog?.builders.find(b => b.id === project.builderId)?.name;
  const builderProjectName = builderCatalog?.projects.find(p => p.id === project.builderProjectId)?.name;
  const builderUnit = builderCatalog?.units.find(u => u.id === project.builderUnitId);
  // Obra gris con metraje: los ambientes son las zonas del plano y no se miden.
  // No depende de que cargue el catálogo de constructoras, para no mostrar medidas un instante.
  const planned = project.projectType === "obra_gris" && !!project.builderUnitId;
  const { zones, failed: zonesFailed, reload: reloadZones } = usePlanZones(planned ? project.builderUnitId : null);
  const [editingZones, setEditingZones] = useState(false);
  const [saves, setSaves] = useState(0);
  const zoneLabels = (zones?.length ? zones : zonePresets).map(z => z.label.toLowerCase());
  const visitFor = (label: string) => project.visits.find(v => v.name.trim().toLowerCase() === label.toLowerCase());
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
        {planned && <section aria-labelledby="builder-plan-heading" className="builder-plan-section mb-4">
          <h2 id="builder-plan-heading" className="text-xl font-bold">Plano del apartamento</h2>
          <p className="text-sm text-slate-700">Elige un área en el plano para configurarla. Muros, pintura, piso y cielo raso se cotizan con el precio cerrado del metraje{builderUnit ? " " + areaLabel(builderUnit.area_m2) : ""}: aquí solo se eligen acabados y productos.</p>
          {!builderUnit ? <p className="builder-plan-empty" aria-live="polite">Cargando plano…</p> : editingZones && zones ? (
            <PlanZoneEditor unit={builderUnit} projectName={builderProjectName} zones={zones}
              onCancel={() => setEditingZones(false)} onSaved={() => { setEditingZones(false); reloadZones(); }} />
          ) : (
            <PlanCanvas unit={builderUnit} projectName={builderProjectName} zones={zones} failed={zonesFailed}
              active={visit?.name} configured={label => !!visitFor(label)} onSelect={onOpenZone}
              onEdit={isAdmin && builderUnit.plan_path && zones ? () => setEditingZones(true) : undefined} />
          )}
        </section>}
        {(!planned || otherVisits.length > 0) && <><div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">{planned ? "Otros ambientes guardados" : "Ambientes del proyecto"}</h2>
          {!planned && <Button onClick={onAddVisit}>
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
              onClick={() => onSelectVisit(item.id)}
              className="visit-room-card"
            >
              <Icon name="room"/>
              <span><strong>{item.space || item.name}</strong><small>{item.space ? item.name + " · " : ""}{planned ? "Sin zona en el plano" : measureStatus(item)}</small></span>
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
            onSaved={() => setSaves(n => n + 1)}
            fixed={planned}
          />
        ) : (
          <p className="mt-4 text-sm">
            {planned ? "Elige un área del plano para elegir sus acabados y productos." :
              "Añade el primer ambiente para registrar sus medidas, foto y materiales."}
          </p>
        )}
      </section>
      <div hidden={!quoteOpen}>
        <QuotationStudio key={project.id} client={client} project={project} visible={quoteOpen} saves={saves} area={builderUnit ? areaLabel(builderUnit.area_m2) : undefined} onRoom={id => { onSectionChange(false); onSelectVisit(id); }} />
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
  onSaved,
  fixed,
}: Pick<Props, "client" | "userId" | "project" | "onUpdateVisit"> & {
  visit: Visit;
  onQuote: () => void;
  onSaved: () => void;
  /** Obra gris con metraje: sin paso de medidas, el precio sale del metraje. */
  fixed: boolean;
}) {
  type Tool = "measures" | "materials" | "visual";
  const positionKey = `visit-task:${userId}:${project.id}:${visit.id}`;
  const [selected, selectTool] = useState<Tool>(() => {
    const last = readVisitPosition(positionKey);
    return last === "materials" || last === "visual" ? last : fixed ? "materials" : "measures";
  });
  function setTool(next: Tool) {
    rememberVisitPosition(positionKey,next);
    selectTool(next);
  }
  const [room, setRoom] = useState<RoomState | null>(null);
  const areas = roomAreas(visit);
  const tool = fixed && selected === "measures" ? "materials" : selected;
  return (
    <div className="mt-5">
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
                      <input type="number" inputMode="decimal" min="0.01" step="0.01"
                        aria-invalid={invalid} aria-describedby={invalid ? `measure-${key}` : undefined}
                        placeholder="0,00" value={visit[key]}
                        onChange={e => onUpdateVisit({ [key]: e.target.value })}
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
          onQuote={onQuote}
          onState={setRoom}
          onSaved={onSaved}
        />
      </div>
      <div hidden={tool !== "visual"}>
        <ImageStudio
          client={client}
          userId={userId}
          visit={visit}
          room={room}
          visible={tool === "visual"}
          onMaterials={() => setTool("materials")}
        />
      </div>
    </div>
  );
}
