"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { AppShell, Toast } from "./components/AppShell";
import { CreateProjectModal } from "./components/CreateProjectModal";
import { DashboardPage } from "./pages/DashboardPage";
import { CatalogPage } from './pages/CatalogPage';
import { AccountPage, QuotesPage } from './pages/AccountPage';
import { RoomConfigurator } from './components/RoomConfigurator';
import { ImageStudio } from './components/ImageStudio';
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { emptyVisit, type Project, type View, type Visit } from "./lib/types";

import { AuthGate } from './components/AuthGate';
import { useDrafts } from './lib/useDrafts';
import { validPhotoName } from './lib/drafts';
import type { SupabaseClient, User } from '@supabase/supabase-js';

export default function Home() {
  return <AuthGate>{(client, user) => <Workspace key={user.id} client={client} user={user}/>}</AuthGate>;
}
function Workspace({ client, user }: { client: SupabaseClient; user: User }) {
  const drafts = useDrafts(client, user.id);
  const { projects, edit: setProjects } = drafts;
  const [activeView, setActiveView] = useState<View>("Inicio");
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const [activeVisit, setActiveVisit] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [query, setQuery] = useState("");
  const saved = !projects.some(p => p.dirty || !p.revision || p.visits.some(v => v.dirty || !v.revision));
  const [notice, setNotice] = useState("");
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string>>({});
  const photoUrls = useRef<Record<string, string>>({});
  useEffect(() => () => { Object.values(photoUrls.current).forEach(url => URL.revokeObjectURL(url)); }, []);

  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(""), 5000); return () => window.clearTimeout(timer); }, [notice]);

  const project = projects.find(item => item.id === activeProject) ?? null;
  const visit = project?.visits.find(item => item.id === activeVisit) ?? project?.visits[0] ?? null;
  const photoPreview = visit ? photoPreviews[visit.id] ?? "" : "";
  const setPhotoPreview = (url: string) => {
    if (!visit) return;
    const previous = photoUrls.current[visit.id];
    if (previous) URL.revokeObjectURL(previous);
    photoUrls.current[visit.id] = url;
    setPhotoPreviews(current => ({ ...current, [visit.id]: url }));
  };
  const filteredProjects = useMemo(() => projects.filter(item => `${item.name} ${item.client} ${item.city}`.toLowerCase().includes(query.toLowerCase())), [projects, query]);
  const openProject = (id: string) => { const item = projects.find(project => project.id === id); setActiveProject(id); setActiveVisit(item?.visits[0]?.id ?? null); setActiveView("Proyectos"); };
  const addProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); const now = new Date().toISOString();
    if (["name", "client", "city"].some(key => !String(form.get(key) ?? "").trim())) { setNotice("Completa nombre, cliente y ciudad con texto válido."); return; }
    const firstVisit = emptyVisit(1);
    const next: Project = { dirty: true, id: crypto.randomUUID(), name: String(form.get("name")).trim(), client: String(form.get("client")).trim(), city: String(form.get("city")).trim(), date: String(form.get("date")), executionDate: String(form.get("executionDate")), visits: [firstVisit], updatedAt: now };
    setProjects(old => [next, ...old]); setShowCreate(false); setActiveView("Proyectos"); setActiveProject(next.id); setActiveVisit(firstVisit.id);
  };
  const updateVisit = (patch: Partial<Visit>) => {
    if (!project || !visit) return;
    setProjects(old => old.map(item => item.id !== project.id ? item : { ...item, updatedAt: new Date().toISOString(), visits: item.visits.map(current => current.id === visit.id ? { ...current, ...patch, dirty: true } : current) }));
  };
  const addVisit = () => {
    if (!project) return; const next = emptyVisit(project.visits.length + 1);
    setProjects(old => old.map(item => item.id === project.id ? { ...item, visits: [...item.visits, next], updatedAt: new Date().toISOString() } : item)); setActiveVisit(next.id);
  };
  const handlePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (!file.type.match(/^image\/(jpeg|png)$/)) { setNotice("Elige una imagen JPG o PNG."); event.target.value = ""; return; }
    if (file.size > 12 * 1024 * 1024) { setNotice("La fotografía supera el límite temporal de 12 MB."); event.target.value = ""; return; }
    if (!validPhotoName(file.name)) { setNotice("El nombre de foto debe ser un basename de hasta 255 bytes, sin rutas ni controles."); return; }
    setPhotoPreview(URL.createObjectURL(file)); updateVisit({ photoName: file.name });
  };
  const navigate = (view: View) => { setActiveProject(null); setActiveVisit(null); setActiveView(view); };
  const pageTitle = project ? project.name : activeView;

  return <AppShell view={activeView} title={pageTitle} saved={saved} projectCount={projects.length} onNavigate={navigate}>
    <section className="border-b bg-white p-4 text-sm" aria-label="Persistencia del borrador">
      <p>{user.email} · Acceso a proyectos propios</p>
      <p role="status" className="my-2">{drafts.message}</p>
      <div className="flex flex-wrap gap-3">
        <button disabled={drafts.busy || !drafts.ready} onClick={drafts.refresh} className="rounded border p-2">Cargar listado del servidor</button>
        {drafts.hasMore && <button disabled={drafts.busy} onClick={drafts.loadMore} className="rounded border p-2">Cargar siguientes 25 proyectos</button>}
        <button disabled={drafts.busy || !drafts.ready} onClick={drafts.save} className="rounded bg-amber-300 p-2">Guardar cambios en servidor</button>
        <button onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(projects, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = 'miranda-borradores.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }} className="rounded border p-2">Exportar copia local</button>
        <button disabled={drafts.busy} onClick={async () => { const { error } = await client.auth.signOut({ scope: 'local' }); if (error) setNotice('No se pudo cerrar sesión. Reintenta.'); }} className="rounded border p-2">Cerrar sesión</button>
      </div>
      {drafts.recoveries.length > 0 && <label className="mt-2 block">Recuperar respaldo de otra pestaña (se conserva el original)<select defaultValue="" disabled={drafts.busy} onChange={e => { if (e.target.value) drafts.recover(e.target.value); e.target.value = ''; }} className="ml-2 border p-2"><option value="">Seleccionar respaldo</option>{drafts.recoveries.map((key, i) => <option key={key} value={key}>Respaldo {i + 1} · {key.slice(-8)}</option>)}</select></label>}
      {drafts.conflict && <section role="alert" className="mt-3 rounded border border-amber-500 p-3"><h2 className="font-bold">Comparar conflicto antes de guardar</h2><div className="grid gap-3 md:grid-cols-2"><div>Tu borrador<pre className="max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify(projects.find(p => p.id === drafts.conflict?.id) ?? projects.flatMap(p => p.visits).find(v => v.id === drafts.conflict?.id), null, 2)}</pre></div><div>Versión del servidor<pre className="max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify(drafts.conflict.remote.find(p => p.id === drafts.conflict?.id) ?? drafts.conflict.remote.flatMap(p => p.visits).find(v => v.id === drafts.conflict?.id), null, 2)}</pre></div></div><button onClick={() => drafts.resolve(true)} className="m-2 rounded border p-2">Conservar mi edición sobre esta revisión</button><button onClick={() => drafts.resolve(false)} className="m-2 rounded border p-2">Usar campos del servidor</button><p>La primera opción prepara un nuevo intento; pulsa Guardar para enviarlo. Si vuelve a cambiar, habrá otro conflicto.</p></section>}
    </section>
    <fieldset disabled={drafts.busy || !drafts.ready}>
    {project && <section className="grid gap-3 px-8 pt-4 sm:grid-cols-4" aria-label="Editar proyecto">{(['name', 'client', 'city', 'date', 'executionDate'] as const).map((field, index) => <label key={field} className="text-sm">{['Nombre', 'Cliente', 'Ciudad', 'Fecha de cotización', 'Fecha prevista de ejecución'][index]}<input className="mt-1 block w-full rounded border p-2" type={(field === 'date' || field === 'executionDate') ? 'date' : 'text'} value={project[field] ?? ""} onChange={e => setProjects(old => old.map(p => p.id === project.id ? { ...p, [field]: e.target.value, dirty: true } : p))}/></label>)}</section>}
    {project && activeProject ? <ProjectDetailPage project={project} visit={visit} photoPreview={photoPreview} onBack={() => { setActiveProject(null); }} onAddVisit={addVisit} onSelectVisit={id => { setActiveVisit(id); }} onUpdateVisit={updateVisit} onPhoto={handlePhoto} onRemovePhoto={() => { setPhotoPreview(""); updateVisit({ photoName: "" }); }} onNotice={setNotice}/> : activeView === "Inicio" ? <DashboardPage projects={projects} onCreate={() => setShowCreate(true)} onOpen={openProject} onProjects={() => setActiveView("Proyectos")}/> : activeView === "Proyectos" ? <ProjectsPage projects={filteredProjects} query={query} setQuery={setQuery} onCreate={() => setShowCreate(true)} onOpen={openProject}/> : activeView === 'Catálogo' ? <CatalogPage client={client} projects={projects}/> : activeView === 'Cotizaciones' ? <QuotesPage projects={projects} onOpen={openProject}/> : <AccountPage user={user} settings={activeView === 'Ajustes'}/>}
    {project && visit && <RoomConfigurator key={`config-${visit.id}`} client={client} userId={user.id} project={project} visit={visit}/>}
    {project && visit && <ImageStudio key={visit.id} client={client} project={project} visit={visit} photoPreview={photoPreview}/>}
    {showCreate && <CreateProjectModal onClose={() => setShowCreate(false)} onSubmit={addProject}/>}
    </fieldset>
    <Toast message={notice} onClose={() => setNotice("")}/>
  </AppShell>;
}
