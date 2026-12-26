import { isFloorTarget, isWallTarget } from './general-prices.ts';
import { chosenFinishes } from './project-scope.ts';

// Avance de un ambiente. Un solo criterio para el plano, las tarjetas de ambientes, la cotización
// y la lista de proyectos: antes cada pantalla medía una cosa distinta.
/** Lo elegido en un ambiente: cuántos acabados tiene y cuáles de los básicos le faltan. */
export type RoomChoices = { finishes: number; missing: string[] };
type Snapshot = { selection?: { target?: string }[] | null; finishes?: { wall?: string | null; ceiling?: string | null } | null };

export function roomChoices(snapshot?: Snapshot | null): RoomChoices {
  const selection = snapshot?.selection ?? [];
  const finishes = snapshot?.finishes;
  const covers = (test: (target: string) => boolean) => selection.some((line) => test(line.target ?? ''));
  return {
    finishes: selection.length + chosenFinishes(finishes).length,
    missing: [
      ...(covers(isFloorTarget) ? [] : ['piso']),
      ...(finishes?.wall || covers(isWallTarget) ? [] : ['muros']),
      // «Sin intervención» también es una decisión.
      ...(finishes?.ceiling ? [] : ['cielo raso']),
    ],
  };
}

export type RoomProgress = { state: 'empty' | 'started' | 'ready' | 'unknown'; label: string; missing: string[] };
type Measures = { width?: string; length?: string; wallHeight?: string };

/**
 * `byArea`: Obra gris con metraje. No se mide y espera piso, muros y cielo raso.
 * En Remodelación cada acabado es opcional: basta con las medidas y un acabado.
 */
export function roomProgress(room: Measures, choices: RoomChoices | undefined, byArea: boolean): RoomProgress {
  const measures = byArea ? [] : ([['ancho', room.width], ['largo', room.length], ['altura', room.wallHeight]] as const)
    .filter(([, value]) => !(Number(value) > 0)).map(([name]) => name as string);
  const unmeasured = measures.length === 3 ? ['medidas'] : measures;
  if (!choices) {
    return { state: 'unknown', missing: unmeasured, label: byArea ? 'Consultando…' : unmeasured.length ? `Falta: ${unmeasured.join(', ')}` : 'Con medidas' };
  }
  if (!choices.finishes && (byArea ? choices.missing.length === 3 : measures.length === 3)) {
    return { state: 'empty', label: 'Sin empezar', missing: byArea ? choices.missing : [...unmeasured, 'acabados'] };
  }
  const missing = [...unmeasured, ...(byArea ? choices.missing : choices.finishes ? [] : ['acabados'])];
  return missing.length ? { state: 'started', missing, label: `En proceso · Falta: ${missing.join(', ')}` } : { state: 'ready', missing, label: 'Listo' };
}
