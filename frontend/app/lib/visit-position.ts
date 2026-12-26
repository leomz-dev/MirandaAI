export function readVisitPosition(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function rememberVisitPosition(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Storage may be disabled. */ }
}
