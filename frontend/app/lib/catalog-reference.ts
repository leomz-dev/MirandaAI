import type { CatalogReference, ReferenceDetails } from "../../../backend/src/catalog-references";
export type { CatalogReference, ReferenceDetails };

/** Código en uso y su categoría. Incluye los de las referencias eliminadas. */
export type CodeEntry = { sku: string; category: string };

const same = (a: string, b: string) => a.trim().localeCompare(b.trim(), "es", { sensitivity: "base" }) === 0;

/** «piso» → «Piso»: una categoría escrita de otra forma no abre un grupo nuevo. */
export const knownCategory = (category: string, codes: readonly CodeEntry[]) =>
  codes.find((entry) => entry.category && same(entry.category, category))?.category ?? category.trim();

/** Código siguiente para la categoría: usa su prefijo más común y el número más alto de ese prefijo en todo el catálogo. */
export function nextCode(category: string, codes: readonly CodeEntry[]) {
  if (!category.trim()) return "";
  const parts = codes.flatMap(({ sku, category }) => {
    const [, prefix, number] = /^(.*?)(\d+)$/.exec(sku.trim().toUpperCase()) ?? [];
    return prefix ? [{ prefix, number, category }] : [];
  });
  const uses = new Map<string, number>();
  for (const part of parts) if (same(part.category, category)) uses.set(part.prefix, (uses.get(part.prefix) ?? 0) + 1);
  const letters = category.normalize("NFD").replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase();
  const prefix = [...uses].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (letters && `${letters}-`);
  if (!prefix) return "";
  const numbers = parts.filter((part) => part.prefix === prefix).map((part) => part.number);
  const next = String(numbers.reduce((top, number) => Math.max(top, Number(number)), 0) + 1);
  return prefix + next.padStart(Math.max(3, ...numbers.map((number) => number.length)), "0");
}

/** Lo que falta en la ficha. El código solo se revisa al crear: después no cambia. */
export function referenceIssues(details: ReferenceDetails, codes: readonly CodeEntry[] | null) {
  const issues: Record<string, string> = {};
  if (!details.name.trim()) issues.name = "Escribe un nombre.";
  if (!details.category.trim()) issues.category = "Escribe una categoría.";
  if (codes) {
    const sku = details.sku.trim();
    if (!sku) issues.sku = "Escribe un código.";
    else if (!/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(sku)) issues.sku = "Usa solo letras sin tilde, números, puntos y guiones.";
    else if (codes.some((entry) => entry.sku.trim().toUpperCase() === sku.toUpperCase()))
      issues.sku = `${sku.toUpperCase()} ya existe. Usa otro código.`;
  }
  return issues;
}

const texts = ["name", "category", "material", "finish", "dimensions"] as const;
/** Misma ficha, sin contar el código ni los espacios sobrantes. */
export const sameDetails = (a: ReferenceDetails, b: ReferenceDetails) =>
  texts.every((key) => a[key].trim() === b[key].trim()) && [...a.spaces].sort().join("|") === [...b.spaces].sort().join("|");

export function toggleSpace(spaces: readonly string[], space: string) {
  if (space === "Todos") return ["Todos"];
  const next = spaces.includes(space) ? spaces.filter((s) => s !== space) : [...spaces.filter((s) => s !== "Todos"), space];
  // Sin ninguno marcado no se ofrecería en ninguna parte.
  return next.length ? next : ["Todos"];
}
