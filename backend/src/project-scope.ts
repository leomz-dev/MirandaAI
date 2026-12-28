// Alcance comercial por tipo de proyecto y por espacio. Solo describe qué se elige;
// los importes siguen saliendo de price_versions al cotizar.

export const projectTypes = [
  { id: 'remodelacion', label: 'Remodelación' },
  { id: 'obra_gris', label: 'Obra gris' },
] as const;
export type ProjectType = (typeof projectTypes)[number]['id'];
export const DEFAULT_PROJECT_TYPE: ProjectType = 'remodelacion';
export const isProjectType = (value: unknown): value is ProjectType =>
  projectTypes.some((type) => type.id === value);
export const projectTypeLabel = (value?: string) =>
  projectTypes.find((type) => type.id === value)?.label ?? 'Remodelación';

export const ceilingOptions = [
  { id: 'estuco', label: 'Estuco' },
  { id: 'drywall_liso', label: 'Drywall liso' },
  { id: 'drywall_perimetral', label: 'Drywall perimetral' },
  { id: 'sin_intervencion', label: 'Sin intervención' },
] as const;
export type CeilingOption = (typeof ceilingOptions)[number]['id'];
export const ceilingLabel = (value?: string | null) =>
  ceilingOptions.find((option) => option.id === value)?.label ?? '';

/** Acabado de los muros sin enchape. Convive con un enchape parcial. */
export const wallOptions = [{ id: 'estucado_liso', label: 'Estucado liso' }] as const;
export type WallOption = (typeof wallOptions)[number]['id'];
export const wallLabel = (value?: string | null) =>
  wallOptions.find((option) => option.id === value)?.label ?? '';

/** Acabados elegidos que no son productos del catálogo. */
export function chosenFinishes(f?: { wall?: string | null; ceiling?: string | null } | null) {
  const wall = wallLabel(f?.wall);
  const ceiling = f?.ceiling === 'sin_intervencion' ? '' : ceilingLabel(f?.ceiling);
  return [
    ...(wall ? [{ key: 'wall', target: 'Paredes', name: wall }] : []),
    ...(ceiling ? [{ key: 'ceiling', target: 'Cielo raso', name: ceiling }] : []),
  ];
}

/** Identidad de una línea elegida: el mismo producto en otra zona es otra línea. «Pared» o «Muros» son «Paredes». */
export const selectionKey = (s: { product_id: string; target: string }) =>
  `${s.product_id}|${s.target.trim().toLocaleLowerCase('es').replace(/^(pared|muros?)$/, 'paredes')}`;

/** Lo que muestra un render: cada referencia en su zona y los acabados sin producto. Si cambia, ya no representa la propuesta. */
export const shownWork = (products: { product_id: string; target: string }[], finishes?: { wall?: string | null; ceiling?: string | null } | null) =>
  // Un enchape elegido antes en «Paredes» puede llamarse ahora «Pared con enchape»: la imagen es la misma.
  [...products.map((p) => selectionKey({ ...p, target: p.target.replace(/^\s*pared con (enchape|pintura)( \d+)?\s*$/i, 'Paredes') })), ...chosenFinishes(finishes).map((f) => `${f.key}|${f.name}`)].sort().join('\n');

/** Tipos de piso nombrados por el negocio. Se reconocen por el campo Material del catálogo. */
export const floorTypes = [
  { id: 'ceramica', label: 'Cerámica', pattern: /^cer[aá]mica$/i },
  { id: 'porcelanato', label: 'Porcelanato', pattern: /^porcelanato$/i },
  { id: 'gran_formato', label: 'Gran formato', pattern: /^gran\s+formato$/i },
] as const;
export type FloorType = (typeof floorTypes)[number]['id'];
export function floorTypeOf(material?: string | null): FloorType | '' {
  const value = (material ?? '').normalize('NFC').trim();
  return floorTypes.find((type) => type.pattern.test(value))?.id ?? '';
}

/**
 * Elementos que se configuran por espacio. `category` remite a un grupo de
 * catalog-taxonomy; sin categoría el elemento no tiene referencias en el catálogo.
 * `ceiling` y `tileHeight` son decisiones sin producto asociado; `wall` admite además enchapes.
 */
export type RoomElement = {
  id: string;
  label: string;
  category?: string;
  kind?: 'ceiling' | 'tileHeight' | 'wall';
};
const floor: RoomElement = { id: 'piso', label: 'Piso', category: 'Piso' };
const ceiling: RoomElement = { id: 'cielo_raso', label: 'Cielo raso', kind: 'ceiling' };
const walls: RoomElement = { id: 'paredes', label: 'Paredes', category: 'Pared', kind: 'wall' };
const spaceElements: Record<string, RoomElement[]> = {
  Sala: [
    { id: 'centro_entretenimiento', label: 'Centro de entretenimiento' },
    { id: 'iluminacion', label: 'Iluminación', category: 'Iluminación' },
    floor,
    walls,
    { ...ceiling, id: 'techo', label: 'Techo (cielo raso)' },
  ],
  'Zona de Labores': [
    { id: 'puerta', label: 'Puerta', category: 'Puertas' },
    { id: 'mueble', label: 'Mueble', category: 'Muebles' },
    floor,
    { id: 'baldosa', label: 'Baldosa de enchape', category: 'Pared' },
    { id: 'altura_enchape', label: 'Altura del enchape', kind: 'tileHeight' },
    // El enchape de este espacio ya tiene su propio elemento.
    { ...walls, category: undefined },
    ceiling,
  ],
};
// El piso y las paredes son los mismos en todo el proyecto: aparecen en cada ambiente.
const commonElements: RoomElement[] = [floor, walls, ceiling];
// Obra gris: proyecto de una constructora, con acabados base por espacio.
const realEstateElements: RoomElement[] = [
  floor,
  { ...walls, id: 'muros', label: 'Muros' },
  ceiling,
];

/** Obra gris usa acabados base; Remodelación conserva los elementos del espacio. */
export function roomElements(projectType: string | undefined, space: string): RoomElement[] {
  if (projectType === 'obra_gris') return realEstateElements;
  return spaceElements[space] ?? commonElements;
}

/** De dónde sale el piso o las paredes de un baño, zona de labores o cocina: del proyecto o elegidos en el propio ambiente. */
export type FinishOrigin = 'project' | 'room';
const validOrigin = (value: unknown) => value === null || value === undefined || value === 'project' || value === 'room';
export type RoomFinishes = {
  wall: WallOption | null;
  ceiling: CeilingOption | null;
  tile_height: string | null;
  floor_type: FloorType | null;
  confirmed: boolean;
  floor_from: FinishOrigin | null;
  wall_from: FinishOrigin | null;
};
export const emptyFinishes = (): RoomFinishes =>
  ({ wall: null, ceiling: null, tile_height: null, floor_type: null, confirmed: false, floor_from: null, wall_from: null });

/** Valida la parte de acabados de una configuración. Ausente equivale a vacío. */
export function validFinishes(value: unknown): value is RoomFinishes | undefined {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const f = value as Record<string, unknown>;
  const keys = Object.keys(f);
  return (
    keys.every((key) => ['wall', 'ceiling', 'tile_height', 'floor_type', 'confirmed', 'floor_from', 'wall_from'].includes(key)) &&
    validOrigin(f.floor_from) && validOrigin(f.wall_from) &&
    (f.wall === null || f.wall === undefined || wallOptions.some((o) => o.id === f.wall)) &&
    (f.ceiling === null || f.ceiling === undefined || ceilingOptions.some((o) => o.id === f.ceiling)) &&
    (f.floor_type === null || f.floor_type === undefined || floorTypes.some((o) => o.id === f.floor_type)) &&
    (f.tile_height === null || f.tile_height === undefined ||
      (typeof f.tile_height === 'string' && /^\d{1,2}(\.\d{1,3})?$/.test(f.tile_height) && Number(f.tile_height) > 0)) &&
    (f.confirmed === undefined || typeof f.confirmed === 'boolean')
  );
}

export function normalizeFinishes(value: unknown): RoomFinishes {
  const f = (value && typeof value === 'object' ? value : {}) as Partial<RoomFinishes>;
  return {
    wall: f.wall ?? null,
    ceiling: f.ceiling ?? null,
    tile_height: f.tile_height ?? null,
    floor_type: f.floor_type ?? null,
    confirmed: f.confirmed === true,
    floor_from: f.floor_from ?? null,
    wall_from: f.wall_from ?? null,
  };
}

/** "Ambiente 2" es un nombre automático: el espacio dice más. Los nombres propios ("Alcoba principal") se respetan. */
export const roomTitle = ({ name, space }: { name: string; space: string }) =>
  space && (!name.trim() || /^Ambiente \d+$/i.test(name.trim())) ? space : name || space;
/** Títulos de una lista de ambientes: los repetidos se numeran para no confundirlos. */
export function roomTitles(rooms: { id: string; name: string; space: string }[]) {
  const titles = rooms.map(roomTitle);
  return new Map(rooms.map((room, i) => [room.id, titles.indexOf(titles[i]) === titles.lastIndexOf(titles[i])
    ? titles[i] : `${titles[i]} ${titles.slice(0, i + 1).filter(t => t === titles[i]).length}`]));
}
