"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import type { View } from "../lib/types";
import type { GuideTarget, GuideTopic } from "../lib/guide";
import { initials } from "../lib/account";
import { BrandLogo } from "./BrandLogo";
import { Icon, type IconName } from "./Icon";
import { Dialog } from "./Dialog";
import { UsageGuide } from "./UsageGuide";
const nav: [View, IconName, string][] = [
  ["Inicio", "home", "Inicio"],
  ["Proyectos", "grid", "Proyectos"],
  ["Catálogo", "box", "Catálogo"],
  ["Cotizaciones", "file", "Cotizaciones"],
  ["Ajustes", "settings", "Ajustes"],
];
export function AppShell({
  view,
  canManageSettings,
  title,
  projectCount,
  onNavigate,
  children,
  email = "",
  guide,
  name = "",
}: {
  view: View;
  canManageSettings: boolean;
  title: string;
  saved: boolean;
  projectCount: number;
  onNavigate: (view: View) => void;
  children: ReactNode;
  email?: string;
  guide: {
    /** Capítulo de la pantalla que se está viendo. */
    topic: () => GuideTopic;
    project: "none" | "measured" | "planned";
    go: (target: GuideTarget) => void;
  };
  name?: string;
}) {
  const [panel, setPanel] = useState<"menu" | null>(null);
  const [topic, setTopic] = useState<GuideTopic | null>(null);
  /** Cierre de la guía en curso y pantalla a la que va después. */
  const leaving = useRef(false);
  const goingTo = useRef<GuideTarget | null>(null);
  const goTo = useRef(guide.go);
  useEffect(() => { goTo.current = guide.go; });
  const activeTitle = title === "Usuarios" ? "Mi cuenta" : title;
  useEffect(() => {
    if (panel !== "menu") return;
    const desktop = window.matchMedia("(min-width: 64rem)");
    const close = () => setPanel(null);
    desktop.addEventListener("change", close);
    window.addEventListener("popstate", close);
    return () => {
      desktop.removeEventListener("change", close);
      window.removeEventListener("popstate", close);
    };
  }, [panel]);

  // La guía ocupa un paso del historial: el botón Atrás del teléfono la cierra sin salir de la pantalla.
  function openGuide() {
    leaving.current = false;
    goingTo.current = null;
    window.history.pushState({ ...window.history.state, guide: true }, "", window.location.href);
    setPanel(null);
    setTopic(guide.topic());
  }
  function closeGuide(target: GuideTarget | null = null) {
    if (leaving.current) return;
    leaving.current = true;
    goingTo.current = target;
    window.history.back();
  }
  const reading = topic !== null;
  useEffect(() => {
    if (!reading) return;
    const close = () => {
      setTopic(null);
      if (goingTo.current) goTo.current(goingTo.current);
    };
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, [reading]);

  function selectPage(target: View) {
    setPanel(null);
    onNavigate(target);
  }
  const monogram = initials(name, email) || "M";
  return (
    <div className="studio-shell min-h-dvh bg-miranda-canvas text-slate-900 lg:flex">
      <a
        href="#workspace-content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-white focus:p-4"
      >
        Saltar al contenido
      </a>
      <aside className="studio-sidebar no-print lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:border-r lg:px-5 lg:py-7">
        <div className="hidden px-2 pb-10 lg:block">
          <BrandLogo />
        </div>
        <nav
          aria-label="Navegación principal"
          className="flex lg:flex-col lg:gap-1"
        >
          {nav.filter(([key]) => key !== "Ajustes" || canManageSettings).map(([key, icon, label]) => (
            <button
              key={key}
              aria-current={view === key ? "page" : undefined}
              onClick={() => onNavigate(key)}
              className={`${key === "Ajustes" ? "hidden lg:flex" : "flex"} min-w-0 items-center rounded-lg text-white transition-colors lg:gap-2 lg:px-3 lg:py-3 lg:text-left lg:text-sm lg:hover:bg-white/10 lg:aria-[current=page]:bg-[#ffc448] lg:aria-[current=page]:text-[#081827] lg:aria-[current=page]:hover:bg-[#ffc448]`}
            >
              <span className="studio-tab-icon">
                <Icon name={icon} size={20} weight={view === key ? "fill" : "regular"} />
              </span>
              <span className="studio-tab-label">{label}</span>
              {key === "Proyectos" && projectCount > 0 && (
                <span className="ml-auto hidden rounded border border-current/40 px-2 text-xs lg:inline">
                  {projectCount}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto hidden pt-8 lg:block">
          <button
            onClick={openGuide}
            className="flex w-full items-center gap-3 rounded-lg border border-white/25 px-3 py-2 text-sm font-semibold"
          >
            <Icon name="guide" size={20} />
            Guía de uso
          </button>
          <button
            aria-current={view === "Usuarios" ? "page" : undefined}
            onClick={() => onNavigate("Usuarios")}
            className="aria-[current=page]:text-amber-300 mt-5 flex w-full items-center gap-3 border-t border-white/25 pt-5 text-left"
          >
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-100 text-[#081827] text-sm font-semibold">
              {monogram}
            </span>
            <span className="min-w-0">
              <strong className="block text-sm">Mi cuenta</strong>
              <span className="block truncate text-xs text-slate-200">
                {name || email}
              </span>
            </span>
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="studio-topbar no-print flex items-center justify-between gap-3 border-b lg:min-h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <div className="shrink-0 lg:hidden"><BrandLogo /></div>
            <span className="hidden lg:block">Espacio de trabajo /</span>
            <strong className="truncate" title={activeTitle}>{activeTitle}</strong>
          </div>
          <button type="button" className="studio-menu-toggle flex shrink-0 items-center justify-center gap-2 lg:hidden"
            aria-haspopup="dialog" aria-expanded={panel === "menu"}
            data-active={view === "Usuarios" || view === "Ajustes"}
            onClick={() => setPanel("menu")}>
            <ListIcon size={22} aria-hidden="true" /> Menú
          </button>
          {process.env.NODE_ENV === "development" && (
            <span className="hidden text-xs text-slate-600 lg:block">
              Entorno de desarrollo
            </span>
          )}
        </header>
        <main id="workspace-content" className="mx-auto max-w-[1500px]">
          {children}
        </main>
        <footer className="flex flex-wrap justify-between gap-3 px-5 py-8 text-xs text-slate-600 lg:px-8">
          <span>Miranda Innovación · Cotizador</span>
          <span>Tus cambios se guardan solos</span>
        </footer>
      </div>
      {panel === "menu" && (
        <Dialog titleId="mobile-menu-heading" onClose={() => setPanel(null)}>
          <div className="flex items-center justify-between gap-2">
            <h2 id="mobile-menu-heading" className="text-xl font-bold">Menú</h2>
            <button type="button" aria-label="Cerrar menú" className="grid size-11 place-items-center rounded-lg bg-slate-100"
              onClick={() => setPanel(null)}>
              <Icon name="close" size={22} />
            </button>
          </div>
          <nav aria-label="Cuenta y ayuda" className="studio-menu-links">
            <button type="button" aria-current={view === "Usuarios" ? "page" : undefined}
              onClick={() => selectPage("Usuarios")}>
              <span className="studio-avatar" aria-hidden="true">{monogram}</span>
              <span>Mi cuenta<small>{name || email}</small></span>
              <CaretRightIcon size={18} aria-hidden="true" />
            </button>
            {canManageSettings && <button type="button" aria-current={view === "Ajustes" ? "page" : undefined}
              onClick={() => selectPage("Ajustes")}>
              <Icon name="settings" size={24} weight="duotone" />
              Ajustes
              <CaretRightIcon size={18} aria-hidden="true" />
            </button>}
            <button type="button" onClick={openGuide}>
              <Icon name="guide" size={24} weight="duotone" />
              Guía de uso
              <CaretRightIcon size={18} aria-hidden="true" />
            </button>
          </nav>
        </Dialog>
      )}
      {topic && <UsageGuide admin={canManageSettings} topic={topic} project={guide.project}
        onGo={closeGuide} onClose={() => closeGuide()} />}
    </div>
  );
}
export function Toast({
  message,
  onClose,
}: {
  message: string;
  onClose: () => void;
}) {
  return message ? (
    <div
      role="status"
      className="studio-toast fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-xl"
    >
      {message}
      <button onClick={onClose} aria-label="Cerrar aviso" className="px-2">
        <Icon name="close" size={18} />
      </button>
    </div>
  ) : null;
}
