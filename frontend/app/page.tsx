"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { AppShell, Toast } from "./components/AppShell";
import { CreateProjectModal } from "./components/CreateProjectModal";
import { DashboardPage } from "./pages/DashboardPage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { emptyVisit, STORAGE_KEY, type Project, type View, type Visit } from "./lib/types";

export default function Home() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeView, setActiveView] = useState<View>("Inicio");
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const [activeVisit, setActiveVisit] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState(true);
  const [notice, setNotice] = useState("");
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string>>({});
  const photoUrls = useRef<Record<string, string>>({});
  useEffect(() => () => { Object.values(photoUrls.current).forEach(url => URL.revokeObjectURL(url)); }, []);

  useEffect(() => {
    try { const raw = localStorage.getItem(STORAGE_KEY); if (raw) setProjects(JSON.parse(raw) as Project[]); }
    catch { setNotice("No se pudieron recuperar los borradores guardados en este navegador."); }
  }, []);
  useEffect(() => {
    if (!projects.length) return;
    setSaved(false);
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(projects.map(item => ({ ...item, visits: item.visits.map(visit => ({ ...visit, photoName: "" })) })))); setSaved(true); }
      catch { setNotice("El almacenamiento local está lleno; copia la información antes de cerrar esta pestaña."); }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [projects]);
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
    const next: Project = { id: crypto.randomUUID(), name: String(form.get("name")).trim(), client: String(form.get("client")).trim(), city: String(form.get("city")).trim(), date: String(form.get("date")), visits: [firstVisit], updatedAt: now };
    setProjects(old => [next, ...old]); setShowCreate(false); setActiveView("Proyectos"); setActiveProject(next.id); setActiveVisit(firstVisit.id);
  };
  const updateVisit = (patch: Partial<Visit>) => {
    if (!project || !visit) return;
    setProjects(old => old.map(item => item.id !== project.id ? item : { ...item, updatedAt: new Date().toISOString(), visits: item.visits.map(current => current.id === visit.id ? { ...current, ...patch } : current) }));
  };
  const addVisit = () => {
    if (!project) return; const next = emptyVisit(project.visits.length + 1);
    setProjects(old => old.map(item => item.id === project.id ? { ...item, visits: [...item.visits, next], updatedAt: new Date().toISOString() } : item)); setActiveVisit(next.id);
  };
  const handlePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (!file.type.match(/^image\/(jpeg|png)$/)) { setNotice("Elige una imagen JPG o PNG."); event.target.value = ""; return; }
    if (file.size > 12 * 1024 * 1024) { setNotice("La fotografía supera el límite temporal de 12 MB."); event.target.value = ""; return; }
    setPhotoPreview(URL.createObjectURL(file)); updateVisit({ photoName: file.name });
  };
  const navigate = (view: View) => { setActiveProject(null); setActiveVisit(null); setActiveView(view); };
  const pageTitle = project ? project.name : activeView;

  return <AppShell view={activeView} title={pageTitle} saved={saved} projectCount={projects.length} onNavigate={navigate}>
    {project && activeProject ? <ProjectDetailPage project={project} visit={visit} photoPreview={photoPreview} onBack={() => { setActiveProject(null); }} onAddVisit={addVisit} onSelectVisit={id => { setActiveVisit(id); }} onUpdateVisit={updateVisit} onPhoto={handlePhoto} onRemovePhoto={() => { setPhotoPreview(""); updateVisit({ photoName: "" }); }} onNotice={setNotice}/> : activeView === "Inicio" ? <DashboardPage projects={projects} onCreate={() => setShowCreate(true)} onOpen={openProject} onProjects={() => setActiveView("Proyectos")}/> : activeView === "Proyectos" ? <ProjectsPage projects={filteredProjects} query={query} setQuery={setQuery} onCreate={() => setShowCreate(true)} onOpen={openProject}/> : <PlaceholderPage view={activeView} onProjects={() => setActiveView("Proyectos")} onCreate={() => setShowCreate(true)}/>}
    {showCreate && <CreateProjectModal onClose={() => setShowCreate(false)} onSubmit={addProject}/>}
    <Toast message={notice} onClose={() => setNotice("")}/>
  </AppShell>;
}
