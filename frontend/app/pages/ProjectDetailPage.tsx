"use client";

import { measureStatus, readVisitPosition, rememberVisitPosition } from "../lib/visit-position";
import { useEffect, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Visit } from "../lib/types";
import { dateLabel, roomSelection, spaces } from "../lib/types";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { RoomConfigurator } from "../components/RoomConfigurator";
import { ImageStudio } from "../components/ImageStudio";
import { QuotationStudio } from "../components/QuotationStudio";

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
  onSelectVisit,
  onUpdateVisit,
  projectEditor,
  persistence,
}: Props) {
  useEffect(() => {
    if (visit && !quoteOpen) rememberVisitPosition(`visit-room:${userId}:${project.id}`, visit.id);
  }, [project.id, visit?.id, userId, quoteOpen]);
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
          {project.client} · {project.city || "Ciudad pendiente"} · Ejecución:{" "}
          {dateLabel(project.executionDate ?? "")}
        </p>
        <details id="project-data-editor" className="mt-2">
          <summary className="w-fit cursor-pointer py-2 text-sm font-semibold underline underline-offset-4">
            Editar datos del proyecto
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">Ambientes del proyecto</h2>
          <Button onClick={onAddVisit}>
            <Icon name="plus" size={16} />
            Añadir ambiente
          </Button>
        </div>
        <div
          role="group"
          aria-label="Ambientes del proyecto"
          className="flex flex-wrap gap-2"
        >
          {project.visits.map((item) => (
            <button
              key={item.id}
              aria-pressed={visit?.id === item.id}
              onClick={() => onSelectVisit(item.id)}
              className="visit-room-card"
            >
              <Icon name="room"/>
              <span><strong>{item.space || item.name}</strong><small>{item.space ? item.name + " · " : ""}{measureStatus(item)}</small></span>
            </button>
          ))}
        </div>

        {visit ? (
          <RoomWorkspace
            key={visit.id}
            client={client}
            userId={userId}
            project={project}
            visit={visit}
            onUpdateVisit={onUpdateVisit}
          />
        ) : (
          <p className="mt-4 text-sm">
            Añade el primer ambiente para registrar sus medidas, foto y
            materiales.
          </p>
        )}
      </section>
      <div hidden={!quoteOpen}>
        <QuotationStudio key={project.id} client={client} project={project} onRoom={id => { onSectionChange(false); onSelectVisit(id); }} />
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
}: Pick<Props, "client" | "userId" | "project" | "onUpdateVisit"> & {
  visit: Visit;
}) {
  type Tool = "measures" | "materials" | "visual";
  const positionKey = `visit-task:${userId}:${project.id}:${visit.id}`;
  const [tool, selectTool] = useState<Tool>(() => {
    const last = readVisitPosition(positionKey);
    return last === "materials" || last === "visual" ? last : "measures";
  });
  function setTool(next: Tool) {
    rememberVisitPosition(positionKey,next);
    selectTool(next);
  }
  const input =
    "mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm focus:border-amber-600 focus:ring-2 focus:ring-amber-100";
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
            ["materials", "Foto y materiales"],
            ["visual", "Preparar visualización"],
          ] as const
        ).map(([id, label]) => (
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
      <section
        hidden={tool !== "measures"}
        className="rounded-xl border border-slate-200 bg-white p-4 md:p-6"
      >
        <h3 className="mb-4 text-lg font-bold">
          Medidas de {visit.space || visit.name}
        </h3>
        <label className="block text-sm font-semibold">
          Espacio a intervenir{" "}
          <span className="ml-1 text-xs font-normal text-amber-700">
            Obligatorio
          </span>
          <select
            className={input}
            value={roomSelection(visit.space)}
            onChange={(e) => onUpdateVisit({ space: e.target.value })}
          >
            <option value="">{visit.space && !roomSelection(visit.space) ? "Selecciona un ambiente principal" : "Selecciona un espacio"}</option>
            {spaces.map((space) => (
              <option key={space}>{space}</option>
            ))}
          </select>
          {visit.space && !roomSelection(visit.space) && (
            <small className="block mt-1 text-slate-600">Ambiente guardado: {visit.space}</small>
          )}
        </label>
        <div className="mt-5">
          <p className="text-sm font-semibold">
            Dimensiones aproximadas{" "}
            <span className="ml-1 text-xs font-normal text-slate-400">
              Metros
            </span>
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            {(
              [
                ["Ancho", "width"],
                ["Largo", "length"],
                ["Altura del muro", "wallHeight"],
              ] as const
            ).map(([label, key]) => (
              <label key={key} className="text-xs text-slate-500">
                {label}
                <span className="relative block">
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    aria-invalid={Boolean(
                      visit[key] && Number(visit[key]) <= 0,
                    )}
                    aria-describedby={
                      visit[key] && Number(visit[key]) <= 0
                        ? `measure-${key}`
                        : undefined
                    }
                    placeholder="0,00"
                    value={visit[key]}
                    onChange={(e) => onUpdateVisit({ [key]: e.target.value })}
                    aria-label={`${label} del espacio en metros`}
                    className={`${input} pr-9`}
                  />
                  {visit[key] && Number(visit[key]) <= 0 && (
                    <span
                      id={`measure-${key}`}
                      className="block text-sm text-red-800"
                    >
                      La medida debe ser mayor que cero.
                    </span>
                  )}
                  <span className="absolute right-3 top-3.5">m</span>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="my-5 border-t border-slate-100" />
        {(
          [
            [
              "Puntos hidráulicos existentes",
              "plumbing",
              ["Sí", "No", "Modificar"],
            ],
            [
              "Estado del piso actual",
              "floor",
              ["Bueno", "Demoler", "Sobreponer"],
            ],
            [
              "Iluminación dominante",
              "lighting",
              ["Natural", "Cálida", "Fría"],
            ],
          ] as const
        ).map(([label, key, options]) => (
          <fieldset key={key} className="mb-4 last:mb-0">
            <legend className="mb-2 text-sm font-semibold">
              {label}{" "}
              <span className="ml-1 text-xs font-normal text-amber-700">
                Obligatorio
              </span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {options.map((option) => (
                <button
                  type="button"
                  key={option}
                  aria-pressed={visit[key] === option}
                  onClick={() => onUpdateVisit({ [key]: option })}
                  className={`rounded-lg border px-3 py-2 text-sm ${visit[key] === option ? "border-amber-500 bg-amber-50 font-semibold text-slate-900" : "border-slate-200 text-slate-600 hover:border-amber-300"}`}
                >
                  {option}
                </button>
              ))}
            </div>
          </fieldset>
        ))}

        <Button
          onClick={() => {
            setTool("materials");
            requestAnimationFrame(() =>
              document.getElementById("room-materials-heading")?.focus(),
            );
          }}
          variant="primary"
          className="mt-5"
        >
          Continuar con foto y materiales <Icon name="arrow" size={16} />
        </Button>
      </section>
      <div hidden={tool !== "materials"}>
        {tool === "materials" && Number(visit.width)>0 && Number(visit.length)>0 && <div className="visit-area">
          <Icon name="ruler"/><strong>{visit.space || visit.name}</strong>
          <span>Piso · {(Number(visit.width)*Number(visit.length)).toLocaleString("es-CO")} m²</span>
          {Number(visit.wallHeight)>0 && <span>Cuatro muros · {(2*(Number(visit.width)+Number(visit.length))*Number(visit.wallHeight)).toLocaleString("es-CO")} m² brutos</span>}
        </div>}
        <RoomConfigurator
          visible={tool === "materials"}
          client={client}
          userId={userId}
          project={project}
          visit={visit}
        />
      </div>
      <div hidden={tool !== "visual"}>
        <ImageStudio
          client={client}
          userId={userId}
          project={project}
          visit={visit}
        />
      </div>
    </div>
  );
}
