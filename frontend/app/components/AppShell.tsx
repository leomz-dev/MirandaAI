"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ListIcon } from "@phosphor-icons/react/dist/csr/List";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import type { View } from "../lib/types";
import { BrandLogo } from "./BrandLogo";
import { Icon, type IconName } from "./Icon";
import { Dialog } from "./Dialog";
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
}: {
  view: View;
  canManageSettings: boolean;
  title: string;
  saved: boolean;
  projectCount: number;
  onNavigate: (view: View) => void;
  children: ReactNode;
  email?: string;
}) {
  const [panel, setPanel] = useState<"menu" | "help" | null>(null);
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

  function selectPage(target: View) {
    setPanel(null);
    onNavigate(target);
  }
  const initials = (email.split("@")[0] || "M").slice(0, 2).toUpperCase();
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
            onClick={() => setPanel("help")}
            className="flex w-full items-center gap-3 rounded-lg border border-white/25 px-3 py-2 text-sm font-semibold"
          >
            <Icon name="guide" size={20} />
            Guía del cotizador
          </button>
          <button
            aria-current={view === "Usuarios" ? "page" : undefined}
            onClick={() => onNavigate("Usuarios")}
            className="aria-[current=page]:text-amber-300 mt-5 flex w-full items-center gap-3 border-t border-white/25 pt-5 text-left"
          >
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-100 text-[#081827] text-sm font-semibold">
              {initials}
            </span>
            <span className="min-w-0">
              <strong className="block text-sm">Mi cuenta</strong>
              <span className="block truncate text-xs text-slate-200">
                {email}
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
              <span className="studio-avatar" aria-hidden="true">{initials}</span>
              <span>Mi cuenta<small>{email}</small></span>
              <CaretRightIcon size={18} aria-hidden="true" />
            </button>
            {canManageSettings && <button type="button" aria-current={view === "Ajustes" ? "page" : undefined}
              onClick={() => selectPage("Ajustes")}>
              <Icon name="settings" size={24} weight="duotone" />
              Ajustes
              <CaretRightIcon size={18} aria-hidden="true" />
            </button>}
            <button type="button" onClick={() => setPanel("help")}>
              <Icon name="guide" size={24} weight="duotone" />
              Guía del cotizador
              <CaretRightIcon size={18} aria-hidden="true" />
            </button>
          </nav>
        </Dialog>
      )}
      {panel === "help" && (
        <Dialog titleId="help-title" onClose={() => setPanel(null)}>
          <h2 id="help-title" className="text-2xl font-bold">
            Guía del cotizador
          </h2>
          <ol className="my-5 list-decimal space-y-4 pl-5 text-sm leading-6">
            <li>En Proyectos, registra el nombre del proyecto, el cliente y la ciudad.</li>
            <li>Añade cada ambiente y anota su ancho, largo y altura.</li>
            <li>En Foto y materiales, elige los acabados de cada ambiente. Si es Obra gris, empieza tocando un área del plano.</li>
            <li>Con una foto del espacio puedes crear un render y elegirlo para la presentación.</li>
            <li>En Cotización, indica la fecha de ejecución y presenta la propuesta al cliente. Los precios dependen de esa fecha y de la ciudad.</li>
            <li>Cuando el cliente esté de acuerdo, emite la cotización: los precios quedan fijos y se crea el PDF. Después la encuentras en Cotizaciones.</li>
          </ol>
          <button
            className="w-full rounded-lg bg-slate-900 p-3 text-white"
            onClick={() => setPanel(null)}
          >
            Cerrar guía
          </button>
        </Dialog>
      )}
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
