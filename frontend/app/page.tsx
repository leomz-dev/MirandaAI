"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CloudCheckIcon } from "@phosphor-icons/react/dist/csr/CloudCheck";
import { AppShell, Toast } from "./components/AppShell";
import { CreateProjectModal, ProjectFields } from "./components/CreateProjectModal";
import { DashboardPage } from "./pages/DashboardPage";
import { CatalogPage } from "./pages/CatalogPage";
import { QuotesPage } from "./pages/QuotesPage";
import { AccountPage } from "./pages/AccountPage";
import { ProjectDetailPage, type RoomTask } from "./pages/ProjectDetailPage";
import { advisorName } from "../../backend/src/advisor";
import { readVisitPosition } from "./lib/visit-position";
import { useTeamDirectory } from "./lib/teamDirectory";
import { TeamProjectPage } from "./pages/TeamProjectPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import {
  emptyVisit,
  type Project,
  type View,
  type Visit,
} from "./lib/types";

import { AuthGate } from "./components/AuthGate";
import { useWorkspaceAccess, type WorkspaceAccess } from "./lib/useWorkspaceAccess";
import { SAVED, useDrafts } from "./lib/useDrafts";
import { byArea, projectProgress } from "./lib/project-progress";
import { chapterFor, type GuideTarget } from "./lib/guide";
import { useRoomProgress } from "./lib/useRoomProgress";
import { ConflictPanel } from "./components/ConflictPanel";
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
  if (access.checking) return <p role="status" className="p-8">Verificando acceso…</p>;
  if (access.revoked) {
    return (
      <main className="mx-auto mt-12 max-w-lg p-5">
        <h1 className="text-xl font-bold">Acceso retirado</h1>
        <p role="alert" className="my-4">Tu cuenta ya no pertenece al equipo. Contacta al administrador si necesitas volver a entrar.</p>
        <Button variant="primary" onClick={() => void client.auth.signOut({ scope: "local" })}>
          Cerrar sesión
        </Button>
      </main>
    );
  }
  return <WorkspaceContent client={client} user={user} access={access} />;
}

function WorkspaceContent({ client, user, access }: {
  client: SupabaseClient;
  user: User;
  access: WorkspaceAccess;
}) {
  const drafts = useDrafts(client, user.id);
  const { projects, edit: setProjects } = drafts;
  const [requestedView, setActiveView] = useState<View>("Inicio");
  const [teamOpen, setTeamOpen] = useState(false);
  const settingsDenied = requestedView === "Ajustes" && !access.canManageSettings;
  const activeView = settingsDenied ? "Inicio" : requestedView;
  const team = useTeamDirectory(client, user.id, user.email, projects, access.canReadTeam, activeView);
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const [activeVisit, setActiveVisit] = useState<string | null>(null);
  const progress = useRoomProgress(client, `${activeView}:${activeProject ?? ""}`);
  const [entryTarget, setEntryTarget] = useState<"overview" | "quote" | null>(
    null,
  );
  const [fromQuotes, setFromQuotes] = useState(false);
  /** Pestaña del ambiente y lista de cotizaciones pedidas desde la guía. */
  const [task, setTask] = useState<RoomTask>();
  const [quotesTurn, setQuotesTurn] = useState(0);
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
    // Obra gris empieza en el plano: cada zona elegida crea su ambiente.
    const zoned = form.get("projectType") === "obra_gris";
    const firstVisit = zoned ? null : emptyVisit(1);
    const next: Project = {
      dirty: true,
      id: crypto.randomUUID(),
      name: String(form.get("name")).trim(),
      client: String(form.get("client")).trim(),
      city: String(form.get("city")).trim(),
      date: String(form.get("date")),
      executionDate: String(form.get("executionDate")),
      ...(form.get("projectType") ? { projectType: String(form.get("projectType")) } : {}),
      ...(form.get("projectType") === "obra_gris" ? { builderId: String(form.get("builderId")), builderProjectId: String(form.get("builderProjectId")), builderUnitId: String(form.get("builderUnitId")) } : {}),
      visits: firstVisit ? [firstVisit] : [],
      updatedAt: now,
    };
    setProjects((old) => [next, ...old]);
    setShowCreate(false);
    setActiveView("Proyectos");
    setEntryTarget("overview");
    setFromQuotes(false);
    setActiveProject(next.id);
    setActiveVisit(firstVisit?.id ?? null);
    location("Proyectos", next.id, firstVisit?.id ?? null);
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
  const updateProject = (patch: Partial<Project>) => {
    if (!project) return;
    setProjects(old => old.map(p => p.id === project.id
      ? { ...p, ...patch, updatedAt: new Date().toISOString(), dirty: true } : p));
  };
  const openZone = (zone: { label: string; space: string }) => {
    if (!project) return;
    const existing = project.visits.find(v => v.name.trim().toLowerCase() === zone.label.toLowerCase());
    const room = existing ?? { ...emptyVisit(project.visits.length + 1), name: zone.label, space: zone.space };
    if (!existing) setProjects(old => old.map(item => item.id === project.id
      ? { ...item, visits: [...item.visits, room], updatedAt: new Date().toISOString() } : item));
    setActiveVisit(room.id);
    location("Proyectos", project.id, room.id, null, fromQuotes);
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
  const showSection = (quote: boolean) => {
    if (!project) return;
    setEntryTarget(quote ? "quote" : "overview");
    location("Proyectos", project.id, visit?.id ?? null, quote ? "quote" : null, fromQuotes);
  };
  const planned = !!project && byArea(project);
  const guide = {
    project: !project ? "none" as const : planned ? "planned" as const : "measured" as const,
    topic: () => {
      if (shared) return "administrar" as const;
      const params = new URLSearchParams(window.location.search);
      const last = project && visit && readVisitPosition(`visit-task:${user.id}:${project.id}:${visit.id}`);
      return chapterFor({
        view: activeView, project: !!project, quote: entryTarget === "quote",
        // En Obra gris no hay pestaña de medidas: el ambiente se abre en sus acabados.
        task: planned && visit && last !== "visual" ? "materials" : last,
        issued: params.get("quotesTab") === "issued" || params.has("folio"),
      }, access.canManageSettings);
    },
    go: (target: GuideTarget) => {
      if (target === "catalog") return navigate("Catálogo");
      if (target === "settings") return navigate("Ajustes");
      if (target === "account") return navigate("Usuarios");
      const quote = target === "quote";
      if (project && (quote || target === "measures" || target === "materials" || target === "visual")) {
        if (quote !== (entryTarget === "quote")) showSection(quote);
        if (!quote) setTask({ tool: target });
        return;
      }
      if (!quote && target !== "issued") return navigate("Proyectos");
      navigate("Cotizaciones");
      const url = new URL(window.location.href);
      if (quote) url.searchParams.delete("quotesTab");
      else url.searchParams.set("quotesTab", "issued");
      window.history.replaceState(window.history.state, "", url);
      setQuotesTurn(turn => turn + 1);
    },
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
  const openQuote = (id: string) => {
    setActiveProject(null);
    setActiveVisit(null);
    setEntryTarget(null);
    setActiveView("Cotizaciones");
    const url = new URL(window.location.href);
    url.search = new URLSearchParams({view: "Cotizaciones", quotesTab: "issued", folio: id}).toString();
    window.history.pushState({}, "", url);
    window.scrollTo({ top: 0 });
  };
  // Lo que falta impide guardar. Una medida mal escrita se guarda igual y se marca en su campo.
  const unsavable = projects.some((p) => (p.dirty || p.visits.some((v) => v.dirty)) &&
    (![p.name, p.client, p.city, p.date].every((value) => value.trim()) || p.visits.some((v) => !v.name.trim())));

  const quiet = saved && !drafts.busy && !drafts.conflict && drafts.message === SAVED;
  const compared = (list: Project[]) => list.find(p => p.id === drafts.conflict?.id) ??
    list.flatMap(p => p.visits).find(v => v.id === drafts.conflict?.id);

  const persistence = (
    <section
      className="studio-sync relative border-b border-slate-200 bg-white px-4 py-2 text-sm sm:px-5 lg:px-8"
      data-quiet={quiet || undefined}
      aria-label="Estado del guardado"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="max-w-2xl text-sm text-slate-700">
          {quiet && <CloudCheckIcon aria-hidden="true" size={18} className="mr-1 inline" />}{drafts.message}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {!saved && drafts.failed && !drafts.conflict && (
            <Button
              disabled={drafts.busy || !drafts.ready || unsavable}
              onClick={drafts.save}
            >
              {drafts.busy ? "Guardando…" : "Reintentar"}
            </Button>
          )}
          <details className="group sm:relative">
            <summary aria-label="Copias y sesión" className="flex min-h-11 cursor-pointer items-center gap-1 rounded-lg text-xs font-semibold sm:px-3 sm:text-sm">
              Copias y sesión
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
                <label className="form-field">
                  Recuperar cambios de otra pestaña
                  <select
                    defaultValue=""
                    disabled={drafts.busy}
                    onChange={(e) => {
                      if (e.target.value) drafts.recover(e.target.value);
                      e.target.value = "";
                    }}
                  >
                    <option value="">Elegir una copia</option>
                    {drafts.recoveries.map((key, i) => (
                      <option key={key} value={key}>
                        Copia {i + 1}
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
                  a.download = "miranda-proyectos.json";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Descargar una copia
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
      {unsavable && (
        <p role="alert" className="mt-2 text-sm text-red-800">
          Completa el nombre, el cliente, la ciudad, la fecha de visita y el nombre de cada ambiente: hasta entonces no se guardan los cambios.
        </p>
      )}
      {drafts.conflict && (
        <ConflictPanel project={projects.find(p => p.id === drafts.conflict?.id || p.visits.some(v => v.id === drafts.conflict?.id))}
          mine={compared(projects)} saved={compared(drafts.conflict.remote)}
          busy={drafts.busy} onResolve={drafts.resolve} />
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
      guide={guide}
      name={advisorName(user.user_metadata?.full_name)}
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
            onQuote={openQuote} />
        ) : project && activeProject ? (
          <ProjectDetailPage
            key={project.id}
            project={project}
            visit={visit}
            client={client}
            userId={user.id}
            quoteOpen={entryTarget === "quote"}
            task={task}
            onSectionChange={showSection}
            backLabel={
              fromQuotes ? "Volver a cotizaciones" : "Volver a proyectos"
            }
            onBack={() => navigate(fromQuotes ? "Cotizaciones" : "Proyectos")}
            onAddVisit={addVisit}
            onOpenZone={openZone}
            isAdmin={access.canEditCatalog}
            onSelectVisit={(id) => {
              setActiveVisit(id);
              location("Proyectos", project.id, id, null, fromQuotes);
            }}
            onUpdateVisit={updateVisit}
            onUpdateProject={updateProject}
            choicesOf={progress.choicesOf}
            onProgress={progress.report}
            persistence={persistence}
            projectEditor={
              <section className="form-panel mt-3" aria-label="Editar proyecto">
                <ProjectFields values={project} onChange={(field, value) => updateProject({ [field]: value })} />
              </section>
            }
          />
        ) : activeView === "Inicio" ? (
          <DashboardPage
            userId={user.id}
            projects={team.directory}
            onCreate={() => setShowCreate(true)}
            progressOf={(p) => projectProgress(p, progress.choicesOf)}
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
            progressOf={(p) => projectProgress(p, progress.choicesOf)}
            more={drafts.hasMore && !(access.canReadTeam && !team.loading && !team.failed) ? { busy: drafts.busy, load: drafts.loadMore } : undefined}
            onCreate={() => setShowCreate(true)}
            onOpen={openProject}
          />
        ) : activeView === "Catálogo" ? (
          <CatalogPage key={String(access.canEditCatalog)} client={client} userId={user.id} isAdmin={access.canEditCatalog} />
        ) : activeView === "Cotizaciones" ? (
          <QuotesPage
            key={`${access.canReadTeam}:${quotesTurn}`}
            client={client}
            projects={team.directory}
            team={access.canReadTeam}
            progressOf={(p) => projectProgress(p, progress.choicesOf)}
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
            client={client}
            onOpenQuote={openQuote}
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
