"use client";

import { useState } from "react";
import type { DirectoryProject } from "../lib/teamDirectory";
import { OwnerFilter } from "../components/OwnerFilter";
import { measureStatus } from "../lib/visit-position";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";

export function ProjectsPage({
  projects,
  team,
  query,
  setQuery,
  onCreate,
  onOpen,
}: {
  projects: DirectoryProject[];
  team: boolean;
  query: string;
  setQuery: (value: string) => void;
  onCreate: () => void;
  onOpen: (id: string) => void;
}) {
  const [responsible, setResponsible] = useState("");
  const owners = new Map(projects.flatMap(p => p.ownerId && p.ownerLabel ? [[p.ownerId, p.ownerLabel] as const] : []));
  const selected = team && owners.has(responsible) ? responsible : "";
  const visible = projects.filter(p => (!selected || p.ownerId === selected) &&
    [p.name,p.client,p.city,p.ownerLabel].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="project-directory">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="mt-2 text-3xl font-bold">Proyectos</h1>
          <p className="mt-2 text-sm text-slate-500">
            {team ? "Consulta las visitas del equipo y continúa tus propios proyectos." : "Retoma una visita o registra el primer ambiente de un cliente."}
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
            placeholder={team ? "Buscar proyecto, cliente, ciudad o asesor" : "Buscar por proyecto, cliente o ciudad"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400"
          />
        </label>
        {team && <OwnerFilter owners={owners} value={selected} onChange={setResponsible} />}
        <span className="px-2 text-xs text-slate-500">
          {visible.length} {visible.length === 1 ? "proyecto" : "proyectos"}
        </span>
      </div>
      <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="project-columns" aria-hidden="true"><span>Proyecto y cliente</span><span>Medición de ambientes</span><span>Última actividad</span><span/></div>
        {visible.length ? (
          [...visible].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(project => {
            const count = project.visits.filter(v=>measureStatus(v)==="Medidas completas").length;
            const total = project.visits.length;
            return <button key={project.id} onClick={()=>onOpen(project.id)} className="project-line">
              <span className="project-identity"><Icon name="grid" size={22}/><span><strong>{project.name}</strong><small>{project.client} · {project.city || "Ciudad pendiente"}</small>{project.ownerLabel && <small>{project.ownerLabel}</small>}</span></span>
              <span className="project-progress"><span>{total ? `${count} de ${total} con medidas` : "Sin ambientes"}</span>
                {total > 0 && <progress aria-label="Ambientes con medidas" value={count} max={total}/>}</span>
              <time dateTime={project.updatedAt}>{project.updatedAt ? new Date(project.updatedAt).toLocaleDateString("es-CO",{day:"numeric",month:"short",year:"numeric"}) : "Sin fecha"}</time>
              <span className="project-resume">{project.readOnly ? "Ver proyecto" : "Continuar visita"} <Icon name="arrow" size={16}/></span>
            </button>;
          })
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
