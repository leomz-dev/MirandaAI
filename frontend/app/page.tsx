"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CloudCheckIcon } from "@phosphor-icons/react/dist/csr/CloudCheck";
import { AppShell, Toast } from "./components/AppShell";
import { CreateProjectModal } from "./components/CreateProjectModal";
import { DashboardPage } from "./pages/DashboardPage";
import { CatalogPage } from "./pages/CatalogPage";
import { QuotesPage } from "./pages/QuotesPage";
import { AccountPage } from "./pages/AccountPage";
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { readVisitPosition } from "./lib/visit-position";
import { useTeamDirectory } from "./lib/teamDirectory";
import { TeamProjectPage } from "./pages/TeamProjectPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import {
  cities,
  emptyVisit,
  type Project,
  type View,
  type Visit,
} from "./lib/types";

import { AuthGate } from "./components/AuthGate";
import { useWorkspaceAccess } from "./lib/useWorkspaceAccess";
import { useDrafts } from "./lib/useDrafts";
import { Button } from "./components/Button";
import type { SupabaseClient, User } from "@supabase/supabase-js";

const SettingsPage = dynamic(() => import("./pages/SettingsPage"), {
  loading: () => <p className="p-8 text-sm" role="status">Abriendo ajustes…</p>,
});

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
  const access = useWorkspaceAccess(client);
  const drafts = useDrafts(client, user.id);
  const { projects, edit: setProjects } = drafts;
  const [requestedView, setActiveView] = useState<View>("Inicio");
  const [teamOpen, setTeamOpen] = useState(false);
  const settingsDenied = requestedView === "Ajustes" && !access.canManageSettings;
  const activeView = settingsDenied ? "Inicio" : requestedView;
  const team = useTeamDirectory(client, user.id, user.email, projects, access.canReadTeam, activeView);
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const [activeVisit, setActiveVisit] = useState<string | null>(null);
  const [entryTarget, setEntryTarget] = useState<"overview" | "quote" | null>(
    null,
  );
  const [fromQuotes, setFromQuotes] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [query, setQuery] = useState("");
  const saved = !projects.some(
    (p) =>
      p.dirty || !p.revision || p.visits.some((v) => v.dirty || !v.revision),
  );
  const [notice, setNotice] = useState("");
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
      setTeamOpen(view === "Ajustes" && url.searchParams.get("section") === "equipo");
      setActiveProject(url.searchParams.get("project"));
      setActiveVisit(url.searchParams.get("room"));
      setFromQuotes(
        window.history.state?.fromQuotes ??
          url.searchParams.get("step") === "quote",
      );
      setEntryTarget(
        url.searchParams.get("project")
          ? url.searchParams.get("step") === "quote"
            ? "quote"
            : "overview"
          : null,
      );
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    if (!settingsDenied || access.checking) return;
    setActiveView("Inicio");
    setActiveProject(null);
    setActiveVisit(null);
    setEntryTarget(null);
    window.history.replaceState({}, "", "?view=Inicio");
    setNotice(access.role ? "Ajustes está disponible solo para administradores." :
      "No se pudo verificar tu rol. Puedes reintentar desde Mi cuenta.");
  }, [settingsDenied, access.checking, access.role]);

  function location(
    view: View,
    projectId: string | null = null,
    roomId: string | null = null,
    step: "quote" | null = null,
    returnToQuotes = false,
  ) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", view);
    url.searchParams.delete("section");
    setTeamOpen(false);
    url.searchParams.delete("folio");
    if (projectId) url.searchParams.set("project", projectId);
    else url.searchParams.delete("project");
    if (roomId) url.searchParams.set("room", roomId);
    else url.searchParams.delete("room");
    if (step) url.searchParams.set("step", step);
    else url.searchParams.delete("step");
    window.history.pushState(
      { ...window.history.state, fromQuotes: returnToQuotes },
      "",
      url,
    );
  }

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const shared = team.directory.find(p => p.id === activeProject && p.readOnly);
  const project = shared ? null : projects.find(item => item.id === activeProject) ?? null;
  const visibleProjectId = project?.id;
  useEffect(() => {
    if (
      listed &&
      !drafts.busy &&
      activeProject &&
      !access.checking && !team.loading && !shared &&
      !project &&
      attemptedLink.current !== activeProject
    ) {
      attemptedLink.current = activeProject;
      void drafts.loadProject(activeProject);
    }
  }, [listed, drafts.busy, activeProject, project, access.checking, team.loading, shared]);
  const visit =
    project?.visits.find((item) => item.id === activeVisit) ??
    project?.visits[0] ??
    null;
  useEffect(() => {
    if (!visibleProjectId || !entryTarget || activeView !== "Proyectos") return;
    const frame = window.requestAnimationFrame(() => {
      const destination = document.getElementById(
        entryTarget === "quote" ? "quote-section" : "project-heading",
      );
      destination?.focus({ preventScroll: true });
      (entryTarget === "quote"
        ? destination
        : destination?.parentElement
      )?.scrollIntoView({ block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [visibleProjectId, activeView, entryTarget]);
  const openProject = (id: string, step: "overview" | "quote" = "overview") => {
    const item = team.directory.find((project) => project.id === id);
    if (item?.readOnly) {
      setActiveProject(id);
      setActiveVisit(null);
      setActiveView("Proyectos");
      setFromQuotes(step === "quote");
      setEntryTarget(null);
      location("Proyectos", id, null, null, step === "quote");
      window.scrollTo({top: 0});
      return;
    }
    const lastRoom = readVisitPosition(`visit-room:${user.id}:${id}`);
    const room = item?.visits.find(v => v.id === lastRoom)?.id ?? item?.visits[0]?.id ?? null;
    setActiveProject(id);
    setActiveVisit(room);
    setActiveView("Proyectos");
    setFromQuotes(step === "quote");
    setEntryTarget(step);
    location(
      "Proyectos",
      id,
      room,
      step === "quote" ? "quote" : null,
      step === "quote",
    );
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
    setEntryTarget("overview");
    setFromQuotes(false);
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
    location("Proyectos", project.id, next.id, null, fromQuotes);
  };
  const navigate = (view: View) => {
    if (view === "Ajustes" && !access.canManageSettings) return;
    setActiveProject(null);
    setActiveVisit(null);
    setEntryTarget(null);
    setActiveView(view);
    location(view);
    window.scrollTo({ top: 0 });
  };
  function showTeam(open: boolean) {
    if (!access.canManageSettings) return;
    if (!open && window.history.state?.fromSettings) {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    if (open) {
      url.searchParams.set("section", "equipo");
      window.history.pushState({ fromSettings: true }, "", url);
    } else {
      url.searchParams.delete("section");
      window.history.replaceState({}, "", url);
    }
    setTeamOpen(open);
  }
  const pageTitle = shared?.name ?? project?.name ?? activeView;
  const openTeamQuote = (id: string) => {
    if (!access.canReadTeam) return;
    setActiveProject(null);
    setActiveVisit(null);
    setEntryTarget(null);
    setActiveView("Cotizaciones");
    const url = new URL(window.location.href);
    url.search = new URLSearchParams({view: "Cotizaciones", quotesTab: "issued", folio: id}).toString();
    window.history.pushState({}, "", url);
    window.scrollTo({ top: 0 });
  };
  const invalidProject = (p: Project) =>
    ["name", "client", "city", "date"].some(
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

  const persistence = (
    <section
      className="studio-sync relative border-b border-slate-200 bg-white px-4 py-2 text-sm sm:px-5 lg:px-8"
      data-quiet={saved && !drafts.busy && !drafts.conflict && drafts.message.startsWith("Listado actualizado") || undefined}
      aria-label="Persistencia del borrador"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="max-w-2xl text-sm text-slate-700">
          {saved && !drafts.conflict && drafts.message.startsWith("Listado actualizado") ? (
            <><CloudCheckIcon aria-hidden="true" size={18} className="mr-1 inline sm:hidden" />Cambios guardados</>
          ) : drafts.message}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {!saved && (
            <Button
              disabled={drafts.busy || !drafts.ready || invalidEdits}
              onClick={drafts.save}
            >
              {drafts.busy ? "Guardando…" : "Guardar cambios en servidor"}
            </Button>
          )}
          {drafts.hasMore && (
            <Button disabled={drafts.busy} onClick={drafts.loadMore}>
              Cargar siguientes 25 proyectos
            </Button>
          )}
          <details className="group sm:relative">
            <summary aria-label="Sincronización y respaldos" className="flex min-h-11 cursor-pointer items-center gap-1 rounded-lg text-xs font-semibold sm:px-3 sm:text-sm">
              <span className="hidden sm:inline">Sincronización y respaldos</span>
              <span className="sm:hidden">Respaldos</span>
              <CaretDownIcon aria-hidden="true" size={15} className="group-open:rotate-180" />
            </summary>
            <div className="absolute inset-x-0 z-10 mx-auto mt-1 grid w-full max-w-[calc(100vw-2rem)] gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:left-auto sm:w-min sm:min-w-64">
              <Button
                disabled={drafts.busy || !drafts.ready}
                onClick={() => { void drafts.refresh(); if (access.canReadTeam) team.reload(); }}
              >
                Actualizar proyectos
              </Button>
              {drafts.recoveries.length > 0 && (
                <label className="grid gap-1 text-sm">
                  Recuperar respaldo de otra pestaña
                  <select
                    defaultValue=""
                    disabled={drafts.busy}
                    onChange={(e) => {
                      if (e.target.value) drafts.recover(e.target.value);
                      e.target.value = "";
                    }}
                    className="w-full rounded-lg border border-slate-300 p-2"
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
                  if (error) setNotice("No se pudo cerrar sesión. Reintenta.");
                  else window.history.replaceState({}, "", "?view=Inicio");
                }}
              >
                Cerrar sesión
              </Button>
            </div>
          </details>
        </div>
      </div>
      {invalidEdits && (
        <p role="alert" className="mt-2 text-sm text-red-800">
          Revisa los datos del proyecto y las medidas indicadas antes de
          guardar.
        </p>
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
  );
  return (
    <AppShell
      canManageSettings={access.canManageSettings}
      view={activeView}
      title={pageTitle}
      saved={saved}
      projectCount={team.directory.length}
      onNavigate={navigate}
      email={user.email}
    >
      {!project && !shared && ["Inicio", "Proyectos", "Cotizaciones"].includes(activeView) && (
        team.failed ? <p role="alert" className="mx-5 mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm">
          No se pudo actualizar la lista del equipo. Tus proyectos siguen disponibles.{" "}
          <button className="font-semibold underline" onClick={team.reload}>Reintentar</button>
        </p> : team.loading ? <p role="status" className="mx-5 mt-4 text-sm">Consultando proyectos del equipo…</p> : null
      )}
      {!project && !shared &&
        (activeView === "Inicio" ||
          activeView === "Proyectos" ||
          drafts.conflict) &&
        persistence}
      <fieldset disabled={!drafts.ready}>
        {shared ? (
          <TeamProjectPage key={shared.id} project={shared} client={client}
            ownerLabel={shared.ownerLabel ?? "Equipo"}
            onBack={() => navigate(fromQuotes ? "Cotizaciones" : "Proyectos")}
            onQuote={openTeamQuote} />
        ) : project && activeProject ? (
          <ProjectDetailPage
            key={project.id}
            project={project}
            visit={visit}
            client={client}
            userId={user.id}
            quoteOpen={entryTarget === "quote"}
            onSectionChange={(quote) => {
              setEntryTarget(quote ? "quote" : "overview");
              location(
                "Proyectos",
                project.id,
                visit?.id ?? null,
                quote ? "quote" : null,
                fromQuotes,
              );
            }}
            backLabel={
              fromQuotes ? "Volver a cotizaciones" : "Volver a proyectos"
            }
            onBack={() => navigate(fromQuotes ? "Cotizaciones" : "Proyectos")}
            onAddVisit={addVisit}
            onSelectVisit={(id) => {
              setActiveVisit(id);
              location("Proyectos", project.id, id, null, fromQuotes);
            }}
            onUpdateVisit={updateVisit}
            persistence={persistence}
            projectEditor={
              <section
                className="grid gap-4 pt-3 sm:grid-cols-2 xl:grid-cols-3"
                aria-label="Editar proyecto"
              >
                {(
                  ["name", "client", "city", "date", "executionDate"] as const
                ).map((field, index) => {
                  const value = String(project[field] ?? "");
                  const invalid = field !== "executionDate" && !value.trim();
                  const onChange = (next: string) =>
                    setProjects((old) =>
                      old.map((p) =>
                        p.id === project.id
                          ? { ...p, [field]: next, updatedAt: new Date().toISOString(), dirty: true }
                          : p,
                      ),
                    );
                  return (
                    <label key={field} className="text-sm">
                      {
                        [
                          "Nombre",
                          "Cliente",
                          "Ciudad",
                          "Fecha de visita",
                          "Fecha prevista de ejecución",
                        ][index]
                      }
                      {field === "city" ? (
                        <select
                          required
                          aria-invalid={invalid}
                          aria-describedby={
                            invalid ? `project-${field}` : undefined
                          }
                          className="mt-1 block w-full rounded border p-2"
                          value={value}
                          onChange={(e) => onChange(e.target.value)}
                        >
                          <option value="" disabled>
                            Selecciona una ciudad
                          </option>
                          {[
                            ...new Set([
                              ...(project.city ? [project.city] : []),
                              ...cities,
                            ]),
                          ].map((city) => (
                            <option key={city} value={city}>
                              {city}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id={`edit-project-${field}`}
                          required={field !== "executionDate"}
                          aria-invalid={invalid}
                          aria-describedby={
                            invalid ? `project-${field}` : undefined
                          }
                          className="mt-1 block w-full rounded border p-2"
                          type={
                            field === "date" || field === "executionDate"
                              ? "date"
                              : "text"
                          }
                          value={value}
                          onChange={(e) => onChange(e.target.value)}
                        />
                      )}
                      {invalid && (
                        <span
                          id={`project-${field}`}
                          className="mt-1 block text-sm text-red-800"
                        >
                          Completa este campo.
                        </span>
                      )}
                    </label>
                  );
                })}
              </section>
            }
          />
        ) : activeView === "Inicio" ? (
          <DashboardPage
            userId={user.id}
            projects={team.directory}
            onCreate={() => setShowCreate(true)}
            onOpen={openProject}
            onProjects={() => navigate("Proyectos")}
            onCatalog={() => navigate("Catálogo")}
            onQuotes={() => navigate("Cotizaciones")}
          />
        ) : activeView === "Proyectos" ? (
          <ProjectsPage
            projects={team.directory}
            team={access.canReadTeam}
            query={query}
            setQuery={setQuery}
            onCreate={() => setShowCreate(true)}
            onOpen={openProject}
          />
        ) : activeView === "Catálogo" ? (
          <CatalogPage key={String(access.canEditCatalog)} client={client} userId={user.id} isAdmin={access.canEditCatalog} />
        ) : activeView === "Cotizaciones" ? (
          <QuotesPage
            key={String(access.canReadTeam)}
            client={client}
            projects={team.directory}
            team={access.canReadTeam}
            onOpen={(id) => openProject(id, "quote")}
            onCreate={() => setShowCreate(true)}
          />
        ) : activeView === "Ajustes" && access.canManageSettings ? (
          <SettingsPage
            client={client}
            userId={user.id}
            teamOpen={teamOpen}
            onTeam={showTeam}
            onRoleChange={access.refresh}
            onNavigate={navigate}
          />
        ) : (
          <AccountPage
            access={access}
            user={user}
            onSignOut={async () => {
              const { error } = await client.auth.signOut({ scope: "local" });
              if (error) setNotice("No se pudo cerrar sesión.");
              else window.history.replaceState({}, "", "?view=Inicio");
            }}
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
