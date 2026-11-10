"use client";

import type { Project } from "../lib/types";
import { dateLabel } from "../lib/types";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";

export function ProjectsPage({
  projects,
  query,
  setQuery,
  onCreate,
  onOpen,
}: {
  projects: Project[];
  query: string;
  setQuery: (value: string) => void;
  onCreate: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <div className="p-5 md:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="mt-2 text-3xl font-bold">Proyectos</h1>
          <p className="mt-2 text-sm text-slate-500">
            Organiza visitas, ambientes y propuestas de tus clientes.
          </p>
        </div>
        <Button variant="primary" onClick={onCreate}>
          <Icon name="plus" size={18} />
          Nuevo proyecto
        </Button>
      </div>
      <div className="mt-7 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
        <label className="flex min-w-0 flex-1 items-center gap-2 px-2 text-slate-400">
          <Icon name="search" size={18} />
          <input
            aria-label="Buscar proyectos"
            placeholder="Buscar por proyecto, cliente o ciudad"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400"
          />
        </label>
        <span className="px-2 text-xs text-slate-500">
          {projects.length} {projects.length === 1 ? "proyecto" : "proyectos"}
        </span>
      </div>
      <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="hidden grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_24px] gap-3 bg-slate-50 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-400 md:grid">
          <span>Proyecto / cliente</span>
          <span>Ambientes</span>
          <span>Fecha de cotización</span>
          <span>Estado</span>
          <span />
        </div>
        {projects.length ? (
          projects.map((project) => (
            <button
              key={project.id}
              onClick={() => onOpen(project.id)}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto_20px] items-center gap-3 border-t border-slate-100 px-4 py-4 text-left hover:bg-amber-50/50 md:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_24px] md:px-5"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-slate-800">
                  <Icon name="grid" size={18} />
                </span>
                <span className="min-w-0">
                  <strong className="block truncate text-sm">
                    {project.name}
                  </strong>
                  <small className="block truncate text-xs text-slate-500">
                    {project.client} · {project.city || "Ciudad pendiente"}
                  </small>
                </span>
              </span>
              <span className="text-xs text-slate-500">
                {project.visits.length}{" "}
                {project.visits.length === 1 ? "ambiente" : "ambientes"}
              </span>
              <span className="hidden text-xs text-slate-500 md:block">
                {dateLabel(project.date)}
              </span>
              <span className="hidden md:block">
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-slate-800">
                  Borrador
                </span>
              </span>
              <Icon name="arrow" size={17} className="text-slate-400" />
            </button>
          ))
        ) : (
          <div className="px-5 py-14 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-xl bg-slate-100 text-slate-500">
              <Icon name="search" />
            </span>
            <h2 className="mt-4 font-bold">
              {query ? "No encontramos proyectos" : "Todavía no hay proyectos"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {query
                ? "Prueba con otro nombre, cliente o ciudad."
                : "Crea tu primer proyecto para comenzar a registrar visitas."}
            </p>
            {!query && (
              <Button onClick={onCreate} className="mt-4">
                <Icon name="plus" size={16} />
                Crear proyecto
              </Button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
