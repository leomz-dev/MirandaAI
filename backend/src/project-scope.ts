// Alcance comercial por tipo de proyecto y por espacio. Solo describe qué se elige;
// los importes siguen saliendo de price_versions al cotizar.

export const projectTypes = [
  { id: 'remodelacion', label: 'Remodelación' },
  { id: 'obra_gris', label: 'Obra gris' },
  { id: 'constructora', label: 'Constructora' },
  { id: 'proyecto_inmobiliario', label: 'Proyecto inmobiliario' },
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
 * `ceiling` y `tileHeight` son decisiones sin producto asociado.
 */
export type RoomElement = {
  id: string;
  label: string;
  category?: string;
  match?: RegExp;
  kind?: 'ceiling' | 'tileHeight';
};
const ceiling: RoomElement = { id: 'cielo_raso', label: 'Cielo raso', kind: 'ceiling' };
const spaceElements: Record<string, RoomElement[]> = {
  Sala: [
    { id: 'centro_entretenimiento', label: 'Centro de entretenimiento' },
    { id: 'iluminacion', label: 'Iluminación', category: 'Iluminación' },
    { id: 'piso', label: 'Piso', category: 'Piso' },
    { ...ceiling, id: 'techo', label: 'Techo (cielo raso)' },
  ],
  'Zona de Labores': [
    { id: 'puerta', label: 'Puerta', category: 'Puertas' },
    { id: 'mueble', label: 'Mueble', category: 'Muebles' },
    { id: 'baldosa', label: 'Baldosa de enchape', category: 'Pared' },
    { id: 'altura_enchape', label: 'Altura del enchape', kind: 'tileHeight' },
    ceiling,
  ],
  Cocina: [ceiling],
  Habitación: [ceiling],
  Baño: [ceiling],
  Comedor: [ceiling],
};
const realEstateElements: RoomElement[] = [
  { id: 'piso', label: 'Piso', category: 'Piso' },
  { id: 'muros', label: 'Muros', category: 'Pared' },
  { id: 'pintura', label: 'Pintura', category: 'Pared', match: /pintura/i },
  ceiling,
];

/** Proyecto inmobiliario usa acabados base; el resto conserva los elementos del espacio. */
export function roomElements(projectType: string | undefined, space: string): RoomElement[] {
  if (projectType === 'proyecto_inmobiliario') return realEstateElements;
  return spaceElements[space] ?? [ceiling];
}

export type RoomFinishes = {
  ceiling: CeilingOption | null;
  tile_height: string | null;
  floor_type: FloorType | null;
  confirmed: boolean;
};
export const emptyFinishes = (): RoomFinishes => ({ ceiling: null, tile_height: null, floor_type: null, confirmed: false });

/** Valida la parte de acabados de una configuración. Ausente equivale a vacío. */
export function validFinishes(value: unknown): value is RoomFinishes | undefined {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const f = value as Record<string, unknown>;
  const keys = Object.keys(f);
  return (
    keys.every((key) => ['ceiling', 'tile_height', 'floor_type', 'confirmed'].includes(key)) &&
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
    ceiling: f.ceiling ?? null,
    tile_height: f.tile_height ?? null,
    floor_type: f.floor_type ?? null,
    confirmed: f.confirmed === true,
  };
}
