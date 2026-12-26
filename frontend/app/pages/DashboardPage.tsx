"use client";
import type { DirectoryProject as Project } from "../lib/teamDirectory";
import { readVisitPosition } from "../lib/visit-position";
import type { projectProgress } from "../lib/project-progress";
import { dateLabel } from "../lib/types";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
export function DashboardPage({
  userId,
  projects,
  progressOf,
  onCreate,
  onOpen,
  onProjects,
  onCatalog,
  onQuotes,
}: {
  userId: string;
  projects: Project[];
  progressOf: (project: Project) => ReturnType<typeof projectProgress>;
  onCreate: () => void;
  onOpen: (id: string) => void;
  onProjects: () => void;
  onCatalog: () => void;
  onQuotes: () => void;
}) {
  const pending = projects.filter(
    (p) =>
      p.dirty || !p.revision || p.visits.some((v) => v.dirty || !v.revision),
  ).length;
  const recent = [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4);
  function roomContext(project: Project) {
    const roomId = readVisitPosition(`visit-room:${userId}:${project.id}`);
    const room = project.visits.find(v => v.id === roomId) ?? project.visits[0];
    if (!room) return "Sin ambientes";
    const task = readVisitPosition(`visit-task:${userId}:${project.id}:${room.id}`);
    const label = task === "visual" ? "Render" : task === "materials" ? "Materiales" : "Medidas";
    return `${room.space || room.name} · ${label}`;
  }
  return (
    <div className="home-workspace">
      <header className="home-start">
        <div className="home-intro">
          <h1>{projects.length ? "Crear un " : "Crea tu primer "}<strong>proyecto</strong></h1>
          <p>Registra al cliente, mide los ambientes y prepara su propuesta.</p>
          <Button variant="primary" onClick={onCreate}><Icon name="plus" size={18} />Nuevo proyecto</Button>
        </div>
        <div className="home-journey">
          <strong>Del primer encuentro a la propuesta</strong>
          <div className="home-journey-steps">
            <span>Medidas</span><span>Materiales</span><span>Cotización</span>
          </div>
        </div>
      </header>
      <div className="studio-dashboard-grid">
      {recent.length > 0 && <section className="surface min-w-0">
        <div className="home-section-heading">
          <h2>Visitas recientes</h2>
          <button onClick={onProjects}>Ver proyectos <Icon name="arrow" size={16}/></button>
        </div>
        {recent.map(p => <button key={p.id} className="home-visit" onClick={()=>onOpen(p.id)}>
          <Icon name="room"/>
          <span><strong>{p.name}</strong><small>{[p.client,p.city].filter(Boolean).join(" · ")}</small>
          <small>{p.readOnly ? p.ownerLabel + " · Solo lectura" : roomContext(p)}{p.visits.length > 0 && " · " + progressOf(p).label}</small></span>
          <span className="home-date">{p.executionDate ? "Ejecución prevista: " + dateLabel(p.executionDate) : "Fecha de ejecución pendiente"}</span>
          <Icon name="arrow" size={16}/>
        </button>)}
      </section>}
      <section className="home-shortcuts">
        <h2>Materiales y cotizaciones</h2>
        <button onClick={onCatalog}><Icon name="box"/><span><strong>Catálogo de materiales</strong><small>Busca por nombre, código o acabado.</small></span><Icon name="arrow" size={17}/></button>
        <button onClick={onQuotes}><Icon name="file"/><span><strong>Cotizaciones</strong><small>Prepara una propuesta o busca una ya emitida.</small></span><Icon name="arrow" size={17}/></button>
      </section>
      </div>
      {projects.length > 0 && <dl className="home-counts">
        <div><dt>Proyectos</dt><dd>{projects.length}</dd></div>
        <div><dt>Ambientes registrados</dt><dd>{projects.reduce((sum,p)=>sum+p.visits.length,0)}</dd></div>
        <div><dt>Proyectos por guardar</dt><dd>{pending}</dd></div>
      </dl>}
    </div>
  );
}
