"use client";

import { useState } from "react";
import type { DirectoryProject } from "../lib/teamDirectory";
import { OwnerFilter } from "../components/OwnerFilter";
import type { projectProgress } from "../lib/project-progress";
import { SearchField } from "../components/FormUI";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";

export function ProjectsPage({
  projects,
  team,
  query,
  setQuery,
  progressOf,
  more,
  onCreate,
  onOpen,
}: {
  projects: DirectoryProject[];
  team: boolean;
  query: string;
  setQuery: (value: string) => void;
  progressOf: (project: DirectoryProject) => ReturnType<typeof projectProgress>;
  /** Quedan proyectos por traer. */
  more?: { busy: boolean; load: () => void };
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
      <div className="directory-filters mt-7">
        <SearchField label="Buscar proyectos" placeholder={team ? "Proyecto, cliente, ciudad o asesor" : "Proyecto, cliente o ciudad"}
          value={query} onChange={e => setQuery(e.target.value)} />
        {team && <OwnerFilter owners={owners} value={selected} onChange={setResponsible} />}
        <span role="status">
          {visible.length} {visible.length === 1 ? "proyecto" : "proyectos"}
        </span>
      </div>
      <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="project-columns" aria-hidden="true"><span>Proyecto y cliente</span><span>Avance</span><span>Última actividad</span><span/></div>
        {visible.length ? (
          [...visible].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(project => {
            const { ready, total, pending, label } = progressOf(project);
            return <button key={project.id} onClick={()=>onOpen(project.id)} className="project-line">
              <span className="project-identity"><Icon name="grid" size={22}/><span><strong>{project.name}</strong><small>{project.client} · {project.city || "Ciudad pendiente"}</small>{project.ownerLabel && <small>{project.ownerLabel}</small>}</span></span>
              <span className="project-progress"><span>{label}</span>
                {total > 0 && !pending && <progress aria-label="Ambientes listos" value={ready} max={total}/>}</span>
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
      {more && <div className="mt-4 text-center"><Button disabled={more.busy} onClick={more.load}>{more.busy ? "Cargando…" : "Ver más proyectos"}</Button></div>}
    </div>
  );
}
