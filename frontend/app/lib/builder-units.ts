import type { BuilderUnitState, ManagedUnit } from "../../../backend/src/builder-units";
import { cities } from "./types.ts";
export type { BuilderUnitState, ManagedUnit };

/**
 * Lo que se escribe en la ficha. El metraje, como texto con punto decimal.
 * La constructora se elige de la lista, se escribe nueva o, al corregir, se le cambia el nombre a la que tiene.
 */
export type UnitDraft = { builder: string; builder_as: "listed" | "new" | "renamed"; project: string; area: string; plan_label: string };

const clean = (text: string) => text.trim().replace(/\s+/g, " ");
/** Igual sin importar tildes, mayúsculas ni espacios de más. */
const key = (text: string) => clean(text).normalize("NFD").replace(/[\u0300\u0301\u0308]/g, "").toLocaleLowerCase("es");
export const sameName = (a: string, b: string) => key(a) === key(b);

export const draftOf = (unit?: ManagedUnit): UnitDraft => unit
  ? { builder: unit.builder, builder_as: "listed", project: unit.project, area: String(unit.area_m2), plan_label: unit.plan_label ?? "" }
  : { builder: "", builder_as: "listed", project: "", area: "", plan_label: "" };
export const sameDraft = (a: UnitDraft, b: UnitDraft) =>
  clean(a.builder) === clean(b.builder) && clean(a.project) === clean(b.project) && clean(a.plan_label) === clean(b.plan_label) && Number(a.area) === Number(b.area);

/** Constructora y proyecto que ya existen con ese nombre. */
export function knownNames(draft: UnitDraft, units: readonly ManagedUnit[]) {
  const ofBuilder = units.filter((unit) => sameName(unit.builder, draft.builder));
  return { builder: ofBuilder[0]?.builder, project: ofBuilder.find((unit) => sameName(unit.project, draft.project))?.project };
}

/** Lo que falta o no vale en la ficha. `current` es el metraje que se corrige. */
export function unitIssues(draft: UnitDraft, units: readonly ManagedUnit[], current?: ManagedUnit) {
  const issues: Record<string, string> = {};
  const others = units.filter((unit) => unit.id !== current?.id);
  const area = Number(draft.area);
  const renamed = !!current && draft.builder_as === "renamed";
  /** La constructora en la que queda el proyecto, con el nombre que tiene hoy. */
  const owner = renamed ? current.builder : draft.builder;
  if (!clean(draft.builder)) {
    if (draft.builder_as === "new") issues.newBuilder = "Escribe el nombre de la constructora.";
    else issues.builder = renamed ? "Escribe el nombre de la constructora." : "Elige la constructora.";
  } else if (renamed && !sameName(draft.builder, current.builder) && others.some((unit) => sameName(unit.builder, draft.builder)))
    issues.builder = "Ya hay otra constructora con ese nombre.";
  if (!clean(draft.project)) issues.project = "Escribe el proyecto.";
  else if (current && others.some((unit) => unit.project_id !== current.project_id && sameName(unit.builder, owner) && sameName(unit.project, draft.project)))
    issues.project = "Esta constructora ya tiene otro proyecto con ese nombre.";
  if (!draft.area) issues.area = "Escribe el metraje.";
  else if (!(area > 0 && area < 1000)) issues.area = "Escribe un metraje entre 1 y 999 m².";
  else if (Number(area.toFixed(2)) !== area) issues.area = "Usa como máximo dos decimales.";
  else if (others.some((unit) => unit.area_m2 === area
    && (current ? unit.project_id === current.project_id : sameName(unit.builder, draft.builder) && sameName(unit.project, draft.project))))
    issues.area = "Ese metraje ya está en este proyecto. Búscalo en la lista.";
  return issues;
}

export const stateLabels: Record<BuilderUnitState, string> = { review: "En revisión", published: "Publicado", retired: "Retirado" };
export const missingCities = (unit: ManagedUnit) => cities.filter((city) => !unit.priced_cities.includes(city));
/** Lo que le falta para usarse completo. */
export const unitPending = (unit: ManagedUnit) => [
  ...(unit.plan_path ? [] : ["plano"]), ...(unit.zones ? [] : ["zonas"]), ...(missingCities(unit).length ? ["precios"] : []),
];
/** «plano, zonas y precios» */
export const inWords = (items: readonly string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`;
/** Sin plano y sin zonas no se publica. Sin precios sí: se puede elegir, pero no cotizar. */
export const canPublish = (unit: ManagedUnit) => unit.state === "retired" || (!!unit.plan_path && unit.zones > 0);
export function stateLabel(unit: ManagedUnit) {
  const pending = unit.state === "retired" ? [] : unitPending(unit);
  return `${stateLabels[unit.state]}${pending.length ? ` · ${pending.length === 1 && pending[0] === "plano" ? "falta" : "faltan"} ${inWords(pending)}` : ""}`;
}

/** Agrupa por constructora lo que coincide con la búsqueda, en el orden en que llega. */
export function groupUnits(units: readonly ManagedUnit[], query: string) {
  const words = key(query).split(" ").filter(Boolean);
  const groups = new Map<string, ManagedUnit[]>();
  for (const unit of units) {
    const text = key(`${unit.builder} ${unit.project} ${String(unit.area_m2).replace(".", ",")}`);
    if (words.every((word) => text.includes(word))) groups.set(unit.builder, [...(groups.get(unit.builder) ?? []), unit]);
  }
  return [...groups].map(([builder, list]) => ({ builder, units: list }));
}
