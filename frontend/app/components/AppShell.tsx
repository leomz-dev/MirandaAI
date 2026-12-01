"use client";
import { useState, type ReactNode } from "react";
import type { View } from "../lib/types";
import { Icon, type IconName } from "./Icon";
import { Dialog } from "./Dialog";
const nav: [View, IconName, string][] = [
  ["Inicio", "home", "Inicio"],
  ["Proyectos", "grid", "Proyectos"],
  ["Catálogo", "box", "Catálogo"],
  ["Cotizaciones", "file", "Cotizaciones"],
  ["Usuarios", "users", "Mi cuenta"],
  ["Ajustes", "settings", "Ajustes"],
];
export function AppShell({
  view,
  title,
  projectCount,
  onNavigate,
  children,
  email = "",
}: {
  view: View;
  title: string;
  saved: boolean;
  projectCount: number;
  onNavigate: (view: View) => void;
  children: ReactNode;
  email?: string;
}) {
  const [help, setHelp] = useState(false);
  const initials = (email.split("@")[0] || "M").slice(0, 2).toUpperCase();
  return (
    <div className="min-h-screen bg-miranda-canvas text-slate-900 lg:flex">
      <a
        href="#workspace-content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-white focus:p-4"
      >
        Saltar al contenido
      </a>
      <aside className="flex shrink-0 flex-col border-b border-slate-200 bg-miranda-sidebar px-4 py-4 lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:border-b-0 lg:border-r lg:px-5 lg:py-7">
        <div className="flex items-center gap-3 px-2 pb-4 lg:pb-10">
          <span className="grid size-10 place-items-center rounded-xl bg-slate-900 text-xl font-bold text-white">
            m
          </span>
          <span className="text-xl font-bold tracking-tight">
            miranda<span className="text-amber-800">AI</span>
          </span>
          <span className="ml-auto text-xs text-slate-600 lg:hidden">
            Espacio de trabajo
          </span>
        </div>
        <nav
          aria-label="Navegación principal"
          className="flex gap-1 overflow-x-auto lg:flex-col"
        >
          {nav.map(([key, icon, label]) => (
            <button
              key={key}
              aria-current={view === key ? "page" : undefined}
              onClick={() => onNavigate(key)}
              className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-3 text-left text-sm transition-colors ${view === key ? "bg-white font-semibold text-slate-950" : "text-slate-700 hover:bg-white/60"}`}
            >
              <Icon name={icon} size={18} />
              {label}
              {key === "Proyectos" && projectCount > 0 && (
                <span className="ml-auto rounded bg-amber-100 px-2 text-xs">
                  {projectCount}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto hidden pt-8 lg:block">
          <button
            onClick={() => setHelp(true)}
            className="flex w-full items-center gap-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
          >
            <Icon name="file" size={18} />
            Guía de uso
          </button>
          <button
            onClick={() => onNavigate("Usuarios")}
            className="mt-5 flex w-full items-center gap-3 border-t border-slate-300 pt-5 text-left"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-sm font-semibold">
              {initials}
            </span>
            <span className="min-w-0">
              <strong className="block text-sm">Mi cuenta</strong>
              <span className="block truncate text-xs text-slate-600">
                {email}
              </span>
            </span>
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex min-h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 lg:px-8">
          <div className="flex min-w-0 gap-3 text-sm">
            <span className="hidden text-slate-600 sm:block">
              Espacio de trabajo /
            </span>
            <strong className="truncate">
              {title === "Usuarios" ? "Mi cuenta" : title}
            </strong>
          </div>
          <button
            onClick={() => setHelp(true)}
            className="text-sm text-slate-700 lg:hidden"
          >
            Guía de uso
          </button>
          <span className="hidden text-xs text-slate-600 lg:block">
            Entorno de desarrollo
          </span>
        </header>
        <main id="workspace-content" className="mx-auto max-w-[1500px]">
          {children}
        </main>
        <footer className="flex flex-wrap justify-between gap-3 px-5 py-8 text-xs text-slate-600 lg:px-8">
          <span>Miranda AI · Espacio de proyectos</span>
          <span>Precios, renders y cotizaciones sujetos a aprobación</span>
        </footer>
      </div>
      {help && (
        <Dialog titleId="help-title" onClose={() => setHelp(false)}>
          <h2 id="help-title" className="text-2xl font-bold">
            Cómo trabajar en Miranda
          </h2>
          <ol className="my-5 list-decimal space-y-4 pl-5 text-sm leading-6">
            <li>
              Crea un proyecto e indica su ciudad y fecha prevista de ejecución.
              Esa fecha determinará la tarifa.
            </li>
            <li>
              Registra los ambientes y sus medidas. Los cambios válidos se
              guardan automáticamente en Supabase.
            </li>
            <li>
              En cada ambiente, carga la fotografía privada y selecciona las
              referencias. La configuración también se guarda automáticamente.
            </li>
            <li>
              El catálogo está en revisión. Sus fichas y precios se editan en un
              borrador privado de Supabase; todavía no se publican.
            </li>
            <li>
              Las instrucciones de visualización pueden prepararse y exportarse.
              La generación de renders y la emisión de cotizaciones aún no están
              habilitadas.
            </li>
          </ol>
          <button
            className="w-full rounded-lg bg-slate-900 p-3 text-white"
            onClick={() => setHelp(false)}
          >
            Entendido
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
      className="fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-xl"
    >
      {message}
      <button onClick={onClose} aria-label="Cerrar aviso" className="px-2">
        <Icon name="close" size={18} />
      </button>
    </div>
  ) : null;
}
