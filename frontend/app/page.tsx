"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AppShell, Toast } from "./components/AppShell";
import { CreateProjectModal } from "./components/CreateProjectModal";
import { DashboardPage } from "./pages/DashboardPage";
import { CatalogPage } from "./pages/CatalogPage";
import { AccountPage, QuotesPage } from "./pages/AccountPage";
import { RoomConfigurator } from "./components/RoomConfigurator";
import { ImageStudio } from "./components/ImageStudio";
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { emptyVisit, type Project, type View, type Visit } from "./lib/types";

import { AuthGate } from "./components/AuthGate";
import { useDrafts } from "./lib/useDrafts";
import { Button } from "./components/Button";
import type { SupabaseClient, User } from "@supabase/supabase-js";

export default function Home() {
  return (
    <AuthGate>
      {(client, user) => (
        <Workspace key={user.id} client={client} user={user} />
      )}
    </AuthGate>
  );
}
function Workspace({ client, user }: { client: SupabaseClient; user: User }) {
  const drafts = useDrafts(client, user.id);
  const { projects, edit: setProjects } = drafts;
  const [activeView, setActiveView] = useState<View>("Inicio");
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const [activeVisit, setActiveVisit] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [query, setQuery] = useState("");
  const saved = !projects.some(
    (p) =>
      p.dirty || !p.revision || p.visits.some((v) => v.dirty || !v.revision),
  );
  const [notice, setNotice] = useState("");
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string>>(
    {},
  );
  const loaded = useRef(false);
  const [listed, setListed] = useState(false);
  const attemptedLink = useRef<string | null>(null);
  useEffect(() => {
    if (drafts.ready && !loaded.current) {
      loaded.current = true;
      void drafts.refresh().finally(() => setListed(true));
    }
  }, [drafts.ready]);
  // Query URLs are durable entry points and browser back/forward restores the same view.
  useEffect(() => {
    const restore = () => {
      const url = new URL(window.location.href);
      const view = url.searchParams.get("view") as View;
      setActiveView(
        [
          "Inicio",
          "Proyectos",
          "Catálogo",
          "Cotizaciones",
          "Usuarios",
          "Ajustes",
        ].includes(view)
          ? view
          : "Inicio",
      );
      setActiveProject(url.searchParams.get("project"));
      setActiveVisit(url.searchParams.get("room"));
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function location(
    view: View,
    projectId: string | null = null,
    roomId: string | null = null,
  ) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", view);
    if (projectId) url.searchParams.set("project", projectId);
    else url.searchParams.delete("project");
    if (roomId) url.searchParams.set("room", roomId);
    else url.searchParams.delete("room");
    window.history.pushState(null, "", url);
  }

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const project = projects.find((item) => item.id === activeProject) ?? null;
  useEffect(() => {
    if (
      listed &&
      !drafts.busy &&
      activeProject &&
      !project &&
      attemptedLink.current !== activeProject
    ) {
      attemptedLink.current = activeProject;
      void drafts.loadProject(activeProject);
    }
  }, [listed, drafts.busy, activeProject, project]);
  const visit =
    project?.visits.find((item) => item.id === activeVisit) ??
    project?.visits[0] ??
    null;
  const photoPreview = visit ? (photoPreviews[visit.id] ?? "") : "";
  const filteredProjects = useMemo(
    () =>
      projects.filter((item) =>
        `${item.name} ${item.client} ${item.city}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [projects, query],
  );
  const openProject = (id: string) => {
    const item = projects.find((project) => project.id === id);
    setActiveProject(id);
    setActiveVisit(item?.visits[0]?.id ?? null);
    setActiveView("Proyectos");
    location("Proyectos", id, item?.visits[0]?.id ?? null);
  };
  const addProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const now = new Date().toISOString();
    if (
      ["name", "client", "city"].some(
        (key) => !String(form.get(key) ?? "").trim(),
      )
    ) {
      setNotice("Completa nombre, cliente y ciudad con texto válido.");
      return;
    }
    const firstVisit = emptyVisit(1);
    const next: Project = {
      dirty: true,
      id: crypto.randomUUID(),
      name: String(form.get("name")).trim(),
      client: String(form.get("client")).trim(),
      city: String(form.get("city")).trim(),
      date: String(form.get("date")),
      executionDate: String(form.get("executionDate")),
      visits: [firstVisit],
      updatedAt: now,
    };
    setProjects((old) => [next, ...old]);
    setShowCreate(false);
    setActiveView("Proyectos");
    setActiveProject(next.id);
    setActiveVisit(firstVisit.id);
    location("Proyectos", next.id, firstVisit.id);
  };
  const updateVisit = (patch: Partial<Visit>) => {
    if (!project || !visit) return;
    setProjects((old) =>
      old.map((item) =>
        item.id !== project.id
          ? item
          : {
              ...item,
              updatedAt: new Date().toISOString(),
              visits: item.visits.map((current) =>
                current.id === visit.id
                  ? { ...current, ...patch, dirty: true }
                  : current,
              ),
            },
      ),
    );
  };
  const addVisit = () => {
    if (!project) return;
    const next = emptyVisit(project.visits.length + 1);
    setProjects((old) =>
      old.map((item) =>
        item.id === project.id
          ? {
              ...item,
              visits: [...item.visits, next],
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    );
    setActiveVisit(next.id);
    location("Proyectos", project.id, next.id);
  };
  const navigate = (view: View) => {
    setActiveProject(null);
    setActiveVisit(null);
    setActiveView(view);
    location(view);
  };
  const pageTitle = project ? project.name : activeView;
  const invalidProject = (p: Project) =>
    ["name", "client", "city", "date", "executionDate"].some(
      (key) => !String(p[key as keyof Project] ?? "").trim(),
    ) ||
    p.visits.some((v) =>
      [v.width, v.length, v.wallHeight].some(
        (value) =>
          value !== "" &&
          (!Number.isFinite(Number(value)) || Number(value) <= 0),
      ),
    );
  const invalidEdits = projects.some(
    (p) => (p.dirty || p.visits.some((v) => v.dirty)) && invalidProject(p),
  );

  return (
    <AppShell
      view={activeView}
      title={pageTitle}
      saved={saved}
      projectCount={projects.length}
      onNavigate={navigate}
      email={user.email}
    >
      {(activeView === "Inicio" ||
        activeView === "Proyectos" ||
        drafts.conflict) && (
        <section
          className="border-b border-slate-200 bg-white px-5 py-3 text-sm lg:px-8"
          aria-label="Persistencia del borrador"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="max-w-2xl text-sm text-slate-700">
              {drafts.message}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={drafts.busy || !drafts.ready}
                onClick={drafts.refresh}
              >
                Cargar listado del servidor
              </Button>
              {drafts.hasMore && (
                <Button disabled={drafts.busy} onClick={drafts.loadMore}>
                  Cargar siguientes 25 proyectos
                </Button>
              )}
              <details className="relative">
                <summary className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm font-semibold">
                  Opciones
                </summary>
                <div className="absolute right-0 z-20 mt-2 grid w-60 gap-1 rounded-xl border bg-white p-2 shadow-lg">
                  <Button
                    onClick={() => {
                      const url = URL.createObjectURL(
                        new Blob([JSON.stringify(projects, null, 2)], {
                          type: "application/json",
                        }),
                      );
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "miranda-borradores.json";
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                  >
                    Exportar copia local
                  </Button>
                  <Button
                    disabled={drafts.busy}
                    onClick={async () => {
                      const { error } = await client.auth.signOut({
                        scope: "local",
                      });
                      if (error)
                        setNotice("No se pudo cerrar sesión. Reintenta.");
                    }}
                  >
                    Cerrar sesión
                  </Button>
                </div>
              </details>
            </div>
          </div>
          {(!saved || project) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <span className="text-sm text-slate-700">
                {saved
                  ? "Datos de proyectos sincronizados con Supabase."
                  : "Guardado automático: hay cambios pendientes de sincronizar."}{" "}
                <span className="text-slate-600">
                  La foto y los productos se guardan en cada ambiente.
                </span>
                {invalidEdits && (
                  <span className="ml-1 text-red-800">
                    Completa los campos del proyecto y corrige las medidas
                    indicadas antes de guardar.
                  </span>
                )}
              </span>
              <Button
                variant="primary"
                disabled={drafts.busy || !drafts.ready || saved || invalidEdits}
                onClick={drafts.save}
              >
                {drafts.busy ? "Guardando…" : "Guardar cambios en servidor"}
              </Button>
            </div>
          )}
          {drafts.recoveries.length > 0 && (
            <label className="mt-2 block">
              Recuperar respaldo de otra pestaña (se conserva el original)
              <select
                defaultValue=""
                disabled={drafts.busy}
                onChange={(e) => {
                  if (e.target.value) drafts.recover(e.target.value);
                  e.target.value = "";
                }}
                className="ml-2 border p-2"
              >
                <option value="">Seleccionar respaldo</option>
                {drafts.recoveries.map((key, i) => (
                  <option key={key} value={key}>
                    Respaldo {i + 1} · {key.slice(-8)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {drafts.conflict && (
            <section
              role="alert"
              className="mt-3 rounded border border-amber-500 p-3"
            >
              <h2 className="font-bold">Comparar conflicto antes de guardar</h2>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  Tu borrador
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
                    {JSON.stringify(
                      projects.find((p) => p.id === drafts.conflict?.id) ??
                        projects
                          .flatMap((p) => p.visits)
                          .find((v) => v.id === drafts.conflict?.id),
                      null,
                      2,
                    )}
                  </pre>
                </div>
                <div>
                  Versión del servidor
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
                    {JSON.stringify(
                      drafts.conflict.remote.find(
                        (p) => p.id === drafts.conflict?.id,
                      ) ??
                        drafts.conflict.remote
                          .flatMap((p) => p.visits)
                          .find((v) => v.id === drafts.conflict?.id),
                      null,
                      2,
                    )}
                  </pre>
                </div>
              </div>
              <button
                onClick={() => drafts.resolve(true)}
                className="m-2 rounded border p-2"
              >
                Conservar mi edición sobre esta revisión
              </button>
              <button
                onClick={() => drafts.resolve(false)}
                className="m-2 rounded border p-2"
              >
                Usar campos del servidor
              </button>
              <p>
                La primera opción prepara un nuevo intento; pulsa Guardar para
                enviarlo. Si vuelve a cambiar, habrá otro conflicto.
              </p>
            </section>
          )}
        </section>
      )}
      <fieldset disabled={!drafts.ready}>
        {project && (
          <section
            className="mx-5 mt-6 grid gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2 xl:grid-cols-3 lg:mx-8"
            aria-label="Editar proyecto"
          >
            {(["name", "client", "city", "date", "executionDate"] as const).map(
              (field, index) => (
                <label key={field} className="text-sm">
                  {
                    [
                      "Nombre",
                      "Cliente",
                      "Ciudad",
                      "Fecha de cotización",
                      "Fecha prevista de ejecución",
                    ][index]
                  }
                  <input
                    required
                    aria-invalid={!String(project[field] ?? "").trim()}
                    aria-describedby={
                      !String(project[field] ?? "").trim()
                        ? `project-${field}`
                        : undefined
                    }
                    className="mt-1 block w-full rounded border p-2"
                    type={
                      field === "date" || field === "executionDate"
                        ? "date"
                        : "text"
                    }
                    value={project[field] ?? ""}
                    onChange={(e) =>
                      setProjects((old) =>
                        old.map((p) =>
                          p.id === project.id
                            ? { ...p, [field]: e.target.value, dirty: true }
                            : p,
                        ),
                      )
                    }
                  />
                  {!String(project[field] ?? "").trim() && (
                    <span
                      id={`project-${field}`}
                      className="mt-1 block text-sm text-red-800"
                    >
                      Completa este campo.
                    </span>
                  )}
                </label>
              ),
            )}
          </section>
        )}
        {project && activeProject ? (
          <ProjectDetailPage
            project={project}
            visit={visit}
            photoPreview={photoPreview}
            onBack={() => navigate("Proyectos")}
            onAddVisit={addVisit}
            onSelectVisit={(id) => {
              setActiveVisit(id);
              location("Proyectos", project.id, id);
            }}
            onUpdateVisit={updateVisit}
            onNotice={setNotice}
          />
        ) : activeView === "Inicio" ? (
          <DashboardPage
            projects={projects}
            onCreate={() => setShowCreate(true)}
            onOpen={openProject}
            onProjects={() => navigate("Proyectos")}
          />
        ) : activeView === "Proyectos" ? (
          <ProjectsPage
            projects={filteredProjects}
            query={query}
            setQuery={setQuery}
            onCreate={() => setShowCreate(true)}
            onOpen={openProject}
          />
        ) : activeView === "Catálogo" ? (
          <CatalogPage client={client} userId={user.id} projects={projects} />
        ) : activeView === "Cotizaciones" ? (
          <QuotesPage
            projects={projects}
            onOpen={openProject}
            onCreate={() => setShowCreate(true)}
            onProjects={() => navigate("Proyectos")}
          />
        ) : (
          <AccountPage
            user={user}
            client={client}
            settings={activeView === "Ajustes"}
            onSignOut={async () => {
              const { error } = await client.auth.signOut({ scope: "local" });
              if (error) setNotice("No se pudo cerrar sesión.");
            }}
          />
        )}
        {project && visit && (
          <RoomConfigurator
            key={`config-${visit.id}`}
            client={client}
            userId={user.id}
            project={project}
            visit={visit}
            onPhotoChange={(url) =>
              setPhotoPreviews((old) => ({ ...old, [visit.id]: url ?? "" }))
            }
          />
        )}
        {project && visit && (
          <ImageStudio
            userId={user.id}
            key={visit.id}
            client={client}
            project={project}
            visit={visit}
            photoPreview={photoPreview}
          />
        )}
        {showCreate && (
          <CreateProjectModal
            onClose={() => setShowCreate(false)}
            onSubmit={addProject}
          />
        )}
      </fieldset>
      <Toast message={notice} onClose={() => setNotice("")} />
    </AppShell>
  );
}
