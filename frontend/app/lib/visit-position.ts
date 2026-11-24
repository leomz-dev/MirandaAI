import type {Visit} from "./types";

export function measureStatus(visit: Visit) {
  const missing = [[visit.width,"ancho"],[visit.length,"largo"],[visit.wallHeight,"altura"]]
    .filter(([value]) => !(Number(value) > 0));
  if (!missing.length) return "Medidas completas";
  return missing.length === 1 ? "Falta " + missing[0][1] : "Medidas pendientes";
}

export function readVisitPosition(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function rememberVisitPosition(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Storage may be disabled. */ }
}
