import { categoryOptions } from './catalog-taxonomy.ts';
import { ceilingLabel, ceilingOptions, floorTypeOf, floorTypes, wallLabel, wallOptions, type ProjectType, type RoomFinishes } from './project-scope.ts';

// Trabajos generales: no son un producto del catálogo o, en Obra gris, se cobran por el metraje
// del apartamento y no por la referencia. Lo usan el cotizador y la pantalla del ambiente.
export type GeneralItem = 'piso' | 'muros' | 'pintura' | 'cielo_raso';
export type GeneralFinish = { item: GeneralItem; finish: string };
export type Surface = 'piso' | 'enchape' | 'pintura';

// La zona es texto libre: «Piso ducha» o «Pared del fondo» se reconocen por su primera palabra.
export const isFloorTarget = (target: string) => /^\s*(pisos?|suelos?)(?!\p{L})/iu.test(target);
export const isWallTarget = (target: string) => /^\s*(pared(es)?|muros?)(?!\p{L})/iu.test(target);

// Dinero en unidades enteras; las cantidades admiten 3 decimales. La pantalla usa la misma cuenta que la cotización.
// BigInt() en vez de literales `n`: el typecheck del frontend apunta a ES2017.
export const scaled = (value: string, decimals: number) => {
  const [whole, frac = ''] = value.split('.');
  return BigInt(whole) * BigInt(10) ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals));
};
export const roundDiv = (numerator: bigint, denominator: bigint) => (numerator + denominator / BigInt(2)) / denominator;
export const lineAmount = (unitAmountMinor: bigint, quantity: string) => roundDiv(unitAmountMinor * scaled(quantity, 3), BigInt(1000));

/** Superficie que cubre una línea: la decide su zona y, si la zona es otra, la categoría del producto. */
export function surfaceOf(category: string, line: { name?: string; target: string }): Surface | null {
  const headings = categoryOptions([/^muros$/i.test(category.trim()) ? 'Pared' : category]);
  if (!headings.includes('Piso') && !headings.includes('Pared')) return null;
  if (headings.includes('Pared') && /pintura/i.test(line.name ?? '')) return 'pintura';
  if (isWallTarget(line.target)) return 'enchape';
  if (isFloorTarget(line.target)) return 'piso';
  return headings.includes('Pared') ? 'enchape' : 'piso';
}

/** Igual que `surfaceOf`, también cuando el producto ya no está en el catálogo: entonces decide la zona. */
export const lineSurface = (category: string | undefined, line: { name?: string; target: string }) =>
  surfaceOf(category ?? (isWallTarget(line.target) ? 'Pared' : isFloorTarget(line.target) ? 'Piso' : line.target), line);

/** Obra gris: trabajo por metraje que corresponde a una referencia de piso, enchape o pintura. */
export function areaFinish(surface: Surface, material?: string | null): GeneralFinish {
  if (surface === 'pintura') return { item: 'pintura', finish: 'general' };
  const type = floorTypeOf(material) || 'otros';
  return surface === 'piso' ? { item: 'piso', finish: type } : { item: 'muros', finish: `enchape_${type}` };
}

export const wallFinish = (f: Pick<RoomFinishes, 'wall'>): GeneralFinish | null =>
  f.wall ? { item: 'muros', finish: f.wall } : null;
export const ceilingFinish = (f: Pick<RoomFinishes, 'ceiling'>): GeneralFinish | null =>
  f.ceiling && f.ceiling !== 'sin_intervencion' ? { item: 'cielo_raso', finish: f.ceiling } : null;

const typeLabels: Record<string, string> = { ceramica: ' en cerámica', porcelanato: ' en porcelanato', gran_formato: ' en gran formato' };
export function generalLabel({ item, finish }: GeneralFinish): string {
  if (item === 'piso') return `Piso${typeLabels[finish] ?? ''}`;
  if (item === 'pintura') return 'Pintura de muros';
  if (item === 'cielo_raso') return `Cielo raso en ${ceilingLabel(finish).toLowerCase() || finish}`;
  return finish.startsWith('enchape_') ? `Enchape${typeLabels[finish.slice(8)] ?? ''}` : `Muros con ${wallLabel(finish).toLowerCase() || finish}`;
}

/** Acabados base que se cobran sin referencia: todo lo que puede pedir el cotizador tiene aquí dónde ponerle precio. */
export function baseFinishes(type: ProjectType): (GeneralFinish & { heading: string; label: string })[] {
  const walls = wallOptions.map(o => ({ heading: 'Paredes', label: o.label as string, item: 'muros' as const, finish: o.id as string }));
  const ceilings = ceilingOptions.flatMap(o => {
    const finish = ceilingFinish({ ceiling: o.id });
    return finish ? [{ heading: 'Cielo raso', label: o.label, ...finish }] : [];
  });
  if (type !== 'obra_gris') return [...walls, ...ceilings];
  const materials = [...floorTypes, { id: 'otros', label: 'Otro material' }];
  return [
    ...materials.map(({ id, label }) => ({ heading: 'Piso', label, item: 'piso' as const, finish: id })),
    ...materials.map(({ id, label }) => ({ heading: 'Enchape', label, item: 'muros' as const, finish: `enchape_${id}` })),
    ...walls, { heading: 'Paredes', label: 'Pintura', ...areaFinish('pintura') }, ...ceilings,
  ];
}

/** Acabados fuera del total y sus ambientes: «el estucado de paredes (Baño) ni el cielo raso (Baño, Sala)». */
export const pendingLabel = (pending: { key: 'wall' | 'ceiling'; room?: string }[]) => (['wall', 'ceiling'] as const)
  .filter(key => pending.some(p => p.key === key))
  .map(key => {
    const rooms = pending.flatMap(p => (p.key === key && p.room) || []);
    return (key === 'wall' ? 'el estucado de paredes' : 'el cielo raso') + (rooms.length ? ` (${rooms.join(', ')})` : '');
  }).join(' ni ');

/** Superficies brutas de un ambiente, antes de descontar vanos. Cero si falta una medida. */
export function grossAreas(widthValue: unknown, lengthValue: unknown, heightValue: unknown) {
  const width = Number(widthValue), length = Number(lengthValue), height = Number(heightValue);
  const footprint = width > 0 && length > 0;
  return {
    Piso: footprint ? width * length : 0,
    Paredes: footprint && height > 0 ? 2 * (width + length) * height : 0,
  };
}

/** Muros por estucar: los cuatro muros menos el enchape. Nulo si falta una medida; cero si el enchape los cubre. */
export function stuccoArea(walls: number, tiles: { unit: string; quantity: string }[]): number | null {
  if (!(walls > 0) || tiles.some(t => t.unit !== 'm2' || !(Number(t.quantity) > 0))) return null;
  return Math.max(0, Number((walls - tiles.reduce((sum, t) => sum + Number(t.quantity), 0)).toFixed(3)));
}
