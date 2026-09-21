import type { View } from "../lib/types";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";

export function PlaceholderPage({ view, onProjects, onCreate }: { view: View; onProjects: () => void; onCreate: () => void }) {
  const catalog = view === "Catálogo";
  const quotes = view === "Cotizaciones";
  const title = catalog ? "Catálogo en preparación" : quotes ? "Cotizaciones" : view;
  return <div className="grid min-h-[65vh] place-items-center p-6 text-center"><div className="max-w-xl"><span className="mx-auto grid size-16 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><Icon name={catalog ? "box" : quotes ? "file" : "settings"} size={28}/></span><p className="mt-5 text-xs font-bold uppercase tracking-[.18em] text-emerald-800">Fase inicial</p><h1 className="mt-2 text-3xl font-bold">{title}</h1><p className="mt-3 text-sm leading-6 text-slate-500">{catalog ? "Estamos preparando las referencias comerciales para publicar un catálogo confiable. Algunos productos aún no tienen precio y hay identificadores repetidos; no mostraremos valores estimados." : quotes ? "La cotización se habilitará cuando existan tarifas vigentes y se definan las reglas comerciales. Ningún importe se calcula en esta versión." : "Esta sección forma parte de la navegación prevista. Su alcance y permisos están pendientes de definición."}</p>{catalog && <div className="my-5 flex flex-wrap justify-center gap-2 text-xs text-amber-800"><span className="rounded-full border border-amber-100 bg-amber-50 px-3 py-1.5">Precios por validar</span><span className="rounded-full border border-amber-100 bg-amber-50 px-3 py-1.5">Referencias por depurar</span></div>}<Button variant="primary" className="mt-5" onClick={quotes ? onProjects : onCreate}>{quotes ? "Ir a proyectos" : "Crear un proyecto"}<Icon name="arrow" size={17}/></Button></div></div>;
}
