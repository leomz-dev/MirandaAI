/** Copia en este dispositivo de lo elegido en un ambiente, una por pestaña. Se borra cuando el servidor confirma. */
export const roomBackupKey = (userId: string, visitId: string) => `miranda-room:${userId}:${visitId}`;
/** Mientras se lleva el piso o las paredes a los demás ambientes del proyecto, el que se abre espera. */
export const sharedWorkKey = (userId: string, projectId: string) => `miranda-shared:${userId}:${projectId}`;
export function roomBackups(key: string) {
  // Con el almacenamiento bloqueado por el navegador no hay copias, pero se sigue guardando en el servidor.
  try { return Object.keys(localStorage).filter(k => k === key || k.startsWith(key + ":tab:")); } catch { return []; }
}
/** Copia en este dispositivo. Sin espacio se sigue igual: lo importante es que llegue al servidor. */
export function writeBackup(tabKey: string, draft: object) {
  try {
    localStorage.setItem(tabKey, JSON.stringify({ ...draft, _savedAt: Date.now() }));
    return true;
  } catch { return false; }
}
/** Hay acabados elegidos aquí que el servidor todavía no tiene: la cotización no los incluye. */
export const hasRoomBackup = (userId: string, visitId: string) => roomBackups(roomBackupKey(userId, visitId)).length > 0;

/** Lo que sigue su curso al cambiar de ambiente: guardados y fotos. Al volver a abrirlo se espera a que termine. */
const inTransit = new Map<string, Promise<unknown>>();
const stay = (e: BeforeUnloadEvent) => e.preventDefault();
export function track<T>(key: string, work: Promise<T>): Promise<T> {
  if (!inTransit.size) window.addEventListener("beforeunload", stay);
  const all = Promise.allSettled([inTransit.get(key), work]);
  inTransit.set(key, all);
  void all.then(() => {
    if (inTransit.get(key) === all) inTransit.delete(key);
    if (!inTransit.size) window.removeEventListener("beforeunload", stay);
  });
  return work;
}
export async function settled(key: string) {
  while (inTransit.has(key)) await inTransit.get(key);
}

/** Copias descartadas que se conservan por ambiente: más llenarían el almacenamiento del navegador. */
const ARCHIVED = 3;
export function archiveBackup(key: string, content: string) {
  const prefix = key + ":archive:";
  const old = Object.keys(localStorage).filter(k => k.startsWith(prefix)).sort();
  for (const k of old.slice(0, Math.max(0, old.length - ARCHIVED + 1))) localStorage.removeItem(k);
  localStorage.setItem(`${prefix}${Date.now()}:${crypto.randomUUID()}`, content);
}
