"use client";

import type { ReactNode } from "react";
import type { View } from "../lib/types";
import { Icon } from "./Icon";

const nav: [View, string][] = [["Inicio", "home"], ["Proyectos", "grid"], ["Catálogo", "box"], ["Cotizaciones", "file"], ["Usuarios", "users"], ["Ajustes", "settings"]];

export function AppShell({ view, title, saved, projectCount, onNavigate, children }: { view: View; title: string; saved: boolean; projectCount: number; onNavigate: (view: View) => void; children: ReactNode }) {
  return <main className="min-h-screen bg-[#f6f8f7] text-slate-800 md:flex">
    <aside className="flex w-full shrink-0 flex-col bg-[#213b35] px-4 py-3 text-white md:min-h-screen md:w-60 md:px-4 md:py-6">
      <div className="flex items-center gap-3 px-2 pb-4 md:pb-8"><span className="grid size-9 place-items-center rounded-xl bg-emerald-100 text-xl font-bold text-emerald-900">m</span><span className="text-lg font-bold tracking-tight">miranda<span className="text-emerald-300">AI</span></span><span className="ml-auto text-[10px] uppercase tracking-widest text-white/50 md:hidden">workspace</span></div>
      <p className="hidden px-3 pb-2 text-[10px] font-semibold uppercase tracking-[.18em] text-white/45 md:block">Espacio de trabajo</p>
      <nav aria-label="Navegación principal" className="flex gap-1 overflow-x-auto md:flex-col">{nav.map(([label, icon]) => <button key={label} onClick={() => onNavigate(label)} className={`flex min-w-max items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition hover:bg-white/10 ${view === label ? "bg-white/15 font-semibold text-white" : "text-white/70"}`}><Icon name={icon} size={18}/><span>{label}</span>{label === "Proyectos" && projectCount > 0 && <span className="ml-auto rounded-full bg-white/15 px-2 py-0.5 text-xs">{projectCount}</span>}</button>)}</nav>
      <div className="mt-auto hidden pt-8 md:block"><div className="mb-5 rounded-xl bg-white/8 p-3"><p className="text-sm font-semibold">¿Necesitas ayuda?</p><p className="mt-1 text-xs text-white/55">Estamos para acompañarte</p></div><div className="flex items-center gap-3 border-t border-white/10 pt-4"><span className="grid size-9 place-items-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-900">LM</span><div><p className="text-sm font-semibold">Mi cuenta</p><p className="text-xs text-white/55">Administrador</p></div></div></div>
    </aside>
    <section className="min-w-0 flex-1">
      <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 md:px-8"><div className="flex min-w-0 items-center gap-2 text-sm"><span className="text-slate-400">Miranda AI</span><span className="text-slate-300">/</span><strong className="truncate">{title}</strong></div><div className="flex items-center gap-4"><span className="flex items-center gap-2 text-xs text-slate-500"><i className={`size-2 rounded-full ${saved ? "bg-emerald-500" : "bg-amber-400"}`}/>{saved ? "Todo guardado" : "Guardando…"}</span><span className="grid size-8 place-items-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-900">LM</span></div></header>
      <div className="mx-auto max-w-[1500px]">{children}</div>
      <footer className="flex flex-wrap justify-between gap-2 px-5 py-6 text-xs text-slate-400 md:px-8"><span>Miranda AI · Cotizador</span><span>Fase inicial · Borradores en este dispositivo</span></footer>
    </section>
  </main>;
}

export function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  if (!message) return null;
  return <div role="status" className="fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl"><Icon name="warning" size={18} className="shrink-0 text-amber-300"/>{message}<button onClick={onClose} aria-label="Cerrar aviso" className="ml-1 text-white/70 hover:text-white"><Icon name="close" size={16}/></button></div>;
}
