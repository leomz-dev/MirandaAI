import { grossAreas, isFloorTarget, isWallTarget, surfaceOf } from './general-prices.ts';
import { selectionKey, type FloorType, type FinishOrigin, type RoomFinishes, type WallOption } from './project-scope.ts';
import type { RoomChoices } from './room-progress.ts';

// El piso y las paredes se eligen una sola vez para todo el proyecto. Baños y zona de labores reciben
// lo mismo, pero pueden tener los suyos; la cocina, solo sus paredes. El cielo raso y los demás productos son de cada ambiente.
// Lo usan el servidor, que lleva el cambio a los demás ambientes, y la pantalla del ambiente.
export const sharedParts = ['piso', 'paredes'] as const;
export type SharedPart = (typeof sharedParts)[number];
export const validSharedParts = (value: unknown): value is SharedPart[] =>
  Array.isArray(value) && value.length <= sharedParts.length && new Set(value).size === value.length &&
  value.every(part => sharedParts.includes(part));

/** `common`: usa siempre lo del proyecto. `flexible`: lo recibe, pero puede cambiarlo. */
export type RoomRole = 'common' | 'flexible';
export type RoomRoles = Readonly<Record<SharedPart, RoomRole>>;
// Siempre los mismos objetos: la pantalla los compara para saber si el espacio cambió.
const shares: RoomRoles = { piso: 'common', paredes: 'common' };
const ownWalls: RoomRoles = { piso: 'common', paredes: 'flexible' };
const ownBoth: RoomRoles = { piso: 'flexible', paredes: 'flexible' };
/** Nulo: aún no se sabe qué espacio es. */
export function roomRoles(space?: string | null): RoomRoles | null {
  const name = space?.normalize('NFC').trim();
  return !name ? null : /ba[ñn]o|labores/i.test(name) ? ownBoth : /cocina/i.test(name) ? ownWalls : shares;
}

type Line = {
  product_id: string;
  quantity: string;
  unit: 'unit' | 'm2' | 'ml';
  target: string;
  name?: string;
  /** Del catálogo. Las líneas guardadas antes de esta regla no la traen: decide su zona. */
  category?: string;
};
export type RoomContent<L extends Line = Line> = { selection: L[]; finishes: RoomFinishes };
export type Measures = { width?: unknown; length?: unknown; height?: unknown };

/** Solo la zona completa es del proyecto: «Piso balcón», «Pared del fondo» o «Salpicadero» son de su ambiente. */
export function partOf(target: string): SharedPart | null {
  const zone = target.trim().toLocaleLowerCase('es');
  return /^pisos?$/.test(zone) ? 'piso' : /^(pared(es)?|muros?)$/.test(zone) ? 'paredes' : null;
}
/** Parte del proyecto a la que pertenece una línea. Una lámpara puesta en «Pared» no es el acabado de los muros. */
export const partIn = (line: Line): SharedPart | null => (line.category && !surfaceOf(line.category, line) ? null : partOf(line.target));
const linesOf = <L extends Line>(selection: L[], part: SharedPart) => selection.filter(line => partIn(line) === part);
/** Ocupa parte de esa superficie, también si su zona tiene otro nombre («Terraza», «Piso balcón»). */
function covers(line: Line, part: SharedPart) {
  const surface = line.category ? surfaceOf(line.category, line) : isFloorTarget(line.target) ? 'piso' : isWallTarget(line.target) ? 'enchape' : null;
  return !!surface && (surface === 'piso') === (part === 'piso');
}
const lineKeys = (lines: Line[]) => lines.map(selectionKey).sort().join('\n');
const wallIn = (content: { finishes?: { wall?: WallOption | null } | null }, part: SharedPart) =>
  part === 'paredes' ? content.finishes?.wall ?? null : null;

/** Qué hay en esa parte, sin las cantidades: esas dependen de las medidas de cada ambiente. */
export const partKey = (content: { selection: Line[]; finishes?: { wall?: WallOption | null } | null }, part: SharedPart) =>
  [lineKeys(linesOf(content.selection, part)), wallIn(content, part) ?? ''].join('|');
const EMPTY = '|';
export const isEmptyPart = (content: Parameters<typeof partKey>[0], part: SharedPart) => partKey(content, part) === EMPTY;

const originKey = { piso: 'floor_from', paredes: 'wall_from' } as const;
export const originOf = (finishes: RoomFinishes, part: SharedPart): FinishOrigin | null => finishes[originKey[part]];
export const withOrigin = (finishes: RoomFinishes, part: SharedPart, origin: FinishOrigin | null): RoomFinishes =>
  ({ ...finishes, [originKey[part]]: origin });
/** Un baño con piso propio, o elegido antes de existir esta regla, conserva el suyo. */
export const follows = (role: RoomRole | null | undefined, content: RoomContent, part: SharedPart) => role === 'common' || (role === 'flexible' &&
  (originOf(content.finishes, part) === 'project' || (originOf(content.finishes, part) !== 'room' && isEmptyPart(content, part))));

/**
 * Antes de esta regla cada enchape se elegía para un solo ambiente, aunque su zona dijera «Paredes» y cubriera
 * apenas una franja. Sigue siendo de su ambiente: ni pasa a los cuatro muros de los demás ni lo borra otro.
 */
export function withOwnTiles<L extends Line>(content: RoomContent<L>, roles: RoomRoles | null): RoomContent<L> {
  if (roles?.paredes !== 'common' || originOf(content.finishes, 'paredes') === 'project' || !linesOf(content.selection, 'paredes').length) return content;
  const taken = new Set(content.selection.map(selectionKey));
  return { ...content, selection: content.selection.map(line => {
    if (partIn(line) !== 'paredes') return line;
    const zone = ownZone('paredes', line.name);
    let own = { ...line, target: zone };
    for (let n = 2; taken.has(selectionKey(own)); n++) own = { ...line, target: `${zone} ${n}` };
    taken.add(selectionKey(own));
    return own;
  }) };
}
/** Zona de un material que cubre solo una parte: se queda en su ambiente. */
export const ownZone = (part: SharedPart, name = '') =>
  part === 'piso' ? 'Piso parcial' : /pintura/i.test(name) ? 'Pared con pintura' : 'Pared con enchape';

const round = (value: number) => Number(value.toFixed(3));
const down = (value: number) => Math.floor(value * 1000 + 1e-6) / 1000;
const measuredIn = (lines: Line[]) => round(lines.reduce((sum, line) => sum + (line.unit === 'm2' ? Number(line.quantity) || 0 : 0), 0));
/** Superficie bruta del ambiente. Cero si falta una medida. */
export function areaOf(part: SharedPart, measures: Measures) {
  const areas = grossAreas(measures.width, measures.length, measures.height);
  return round(part === 'piso' ? areas.Piso : areas.Paredes);
}
/** Superficie que les queda a las líneas del proyecto: la del ambiente menos sus zonas particulares. Nulo sin medidas. */
function freeArea(selection: Line[], part: SharedPart, measures: Measures) {
  const area = areaOf(part, measures);
  return area > 0 ? round(area - measuredIn(selection.filter(line => partIn(line) !== part && covers(line, part)))) : null;
}

/** Piso o paredes del proyecto. `share` es la parte que cubre cada referencia cuando hay varias. */
export type SharedChoice<L extends Line = Line> = { lines: (L & { share: number })[]; wall: WallOption | null; floor_type: FloorType | null };
export function sharedChoice<L extends Line>(content: RoomContent<L>, part: SharedPart): SharedChoice<L> {
  const lines = linesOf(content.selection, part);
  const total = measuredIn(lines);
  return {
    // Una sola referencia cubre toda la superficie de los demás, aunque aquí se haya ajustado el área a mano.
    lines: lines.map(line => ({ ...line, share: line.unit === 'm2' && total > 0 ? Number(line.quantity) / total : 1 })),
    wall: wallIn(content, part),
    floor_type: part === 'piso' ? content.finishes.floor_type : null,
  };
}
export const choiceKey = (choice: SharedChoice, part: SharedPart) =>
  partKey({ selection: choice.lines, finishes: { wall: choice.wall } }, part);

/** Reparte una superficie entre las referencias elegidas. Nulo si alguna se queda sin área. */
function fill<L extends Line>(lines: SharedChoice<L>['lines'], area: number): L[] | null {
  let left = area;
  const filled = lines.map(({ share, ...line }, index) => {
    // La última se queda con lo que resta: así no sobran ni faltan milésimas.
    const quantity = index === lines.length - 1 ? round(left) : down(share * area);
    left -= quantity;
    return { ...line, quantity: String(quantity) } as unknown as L;
  });
  return filled.some(line => !(Number(line.quantity) > 0) || Number(line.quantity) >= 1000000) ? null : filled;
}
/** Sustituye las líneas de una parte, en el mismo lugar de la lista. */
function withPart<L extends Line>(content: RoomContent<L>, part: SharedPart, lines: L[], finishes: Partial<RoomFinishes>): RoomContent<L> {
  const at = content.selection.findIndex(line => partIn(line) === part);
  const others = content.selection.filter(line => partIn(line) !== part);
  const before = at < 0 ? others.length : content.selection.slice(0, at).filter(line => partIn(line) !== part).length;
  return { selection: [...others.slice(0, before), ...lines, ...others.slice(before)], finishes: { ...content.finishes, ...finishes } };
}
const finishesOf = (source: { floor_type: FloorType | null; wall: WallOption | null }, part: SharedPart, origin: FinishOrigin | null): Partial<RoomFinishes> =>
  ({ ...(part === 'piso' ? { floor_type: source.floor_type } : { wall: source.wall }), [originKey[part]]: origin });

/**
 * El ambiente con el piso o las paredes del proyecto. Cambia la referencia, no el área que ya cubría: pudo ajustarse
 * a mano. Si no había nada, cubre lo que quede libre según sus medidas. Nulo si no se sabe cuánto o ya no queda.
 */
export function withShared<L extends Line>(content: RoomContent<L>, choice: SharedChoice<L>, part: SharedPart,
  { measures, byArea, stale = false }: {
    measures: Measures;
    /** Obra gris: la referencia no lleva cantidad, la cubre el precio por metraje. */
    byArea: boolean;
    /** El área que había es de otras medidas y no se sabe cuáles: se calcula de nuevo. */
    stale?: boolean;
  }): RoomContent<L> | null {
  let lines = linesOf(content.selection, part);
  if (lineKeys(lines) !== lineKeys(choice.lines)) {
    if (byArea) lines = choice.lines.map(({ share: _, ...line }) => ({ ...line, unit: 'unit', quantity: '1' }) as unknown as L);
    else if (!choice.lines.length) lines = [];
    // Lo que no se vende por m² no se puede calcular para otro ambiente.
    else if (choice.lines.some(line => line.unit !== 'm2')) return null;
    else {
      const had = measuredIn(lines), free = freeArea(content.selection, part, measures);
      const filled = fill(choice.lines, had > 0 && !(stale && free !== null) ? had : free ?? 0);
      if (!filled) return null;
      lines = filled;
    }
  }
  return withPart(content, part, lines, finishesOf(choice, part, 'project'));
}

/** Ambientes que ya tienen lo elegido y los que lo recibirán cuando se midan. */
export type Spread = { rooms: Record<string, RoomChoices>; waiting: string[] };

const sides = ['width', 'length', 'height'] as const;
export const sameMeasures = (a: Measures, b: Measures) => sides.every(side => (Number(a[side]) || 0) === (Number(b[side]) || 0));
/** Las que valen para calcular: mientras una medida está borrada para corregirla, vale la de antes. */
export function settledMeasures(known: Measures | undefined, now: Measures): Measures {
  if (!known || !sides.some(side => Number(known[side]) > 0 && !(Number(now[side]) > 0))) return now;
  const settled = Object.fromEntries(sides.map(side => [side, (Number(now[side]) > 0 ? now : known)[side]]));
  return sameMeasures(known, settled) ? known : settled;
}

/** Las medidas cambiaron: lo que cubría toda la superficie la sigue cubriendo. Un área escrita a mano no se toca. */
export const refitted = <L extends Line>(selection: L[], before: Measures, after: Measures): L[] =>
  sharedParts.reduce((lines, part) => refittedPart(lines, part, areaOf(part, before), areaOf(part, after)), selection);
function refittedPart<L extends Line>(selection: L[], part: SharedPart, old: number, next: number): L[] {
  const lines = selection.filter(line => line.unit === 'm2' && covers(line, part));
  if (!lines.length || !(old > 0) || !(next > 0) || old === next || Math.abs(measuredIn(lines) - old) > 0.001) return selection;
  const resized = fill(lines.map(line => ({ ...line, share: Number(line.quantity) / old })), next);
  return resized ? selection.map(line => (lines.includes(line) ? resized[lines.indexOf(line)] : line)) : selection;
}
/** Áreas que siguen en pie: también las que pasaron a la referencia nueva del proyecto. */
export const carried = <L extends Line>(selection: L[], next: RoomContent<L>) => selection.filter(line => {
  const part = partIn(line);
  return !part || linesOf(next.selection, part).length > 0;
});
/** Quedan cantidades escritas a mano que dependían de las medidas que cambiaron: alguien tiene que mirarlas. */
export const needsReview = (before: Line[], after: Line[], known: Measures | undefined, now: Measures) =>
  after.some(line => line.unit !== 'unit' && before.includes(line) &&
    (!known || !sharedParts.some(part => covers(line, part) && areaOf(part, known) === areaOf(part, now))));

/**
 * Une lo que se eligió aquí con lo que llegó de otro ambiente. `base` es lo último que se confirmó en esta pantalla.
 * Nulo si alguien cambió algo más que el piso o las paredes del proyecto: entonces sí son dos versiones.
 */
export function joined<L extends Line>(base: RoomContent<L>, mine: RoomContent<L>, server: RoomContent<L>, share: SharedPart[] = []): RoomContent<L> | null {
  const amounts = (lines: Line[]) => lines.map(line => [selectionKey(line), line.unit, line.quantity]);
  const rest = ({ selection, finishes }: RoomContent<L>) => JSON.stringify([amounts(selection.filter(line => !partIn(line))),
    finishes.ceiling, finishes.tile_height, finishes.confirmed]);
  // Si aquí ya se tiene lo mismo, tampoco hay dos versiones: aquel guardado llegó, aunque se perdiera su respuesta.
  if (rest(server) !== rest(base) && rest(server) !== rest(mine)) return null;
  let result = mine;
  for (const part of sharedParts) {
    if (share.includes(part) || partKey(mine, part) !== partKey(base, part)) continue;
    const kept = linesOf(mine.selection, part), theirs = linesOf(server.selection, part);
    // Aquí solo se ajustó el área: se conserva con la referencia nueva.
    const adjusted = JSON.stringify(amounts(kept)) !== JSON.stringify(amounts(linesOf(base.selection, part)));
    if (adjusted && partKey(server, part) === partKey(base, part)) continue;
    const lines = adjusted && measuredIn(kept) > 0 ? fill(sharedChoice(server, part).lines, measuredIn(kept)) ?? theirs : theirs;
    result = withPart(result, part, lines, finishesOf(server.finishes, part, originOf(server.finishes, part)));
  }
  return result;
}
