// A product may belong to several headings; visiting a heading never changes its source label.
export const roomHeadings = ["Cocina", "Baño", "Sala", "Comedor", "Habitación", "Zona de Labores"] as const;

const roomGroups: Record<string, readonly string[]> = {
  "Baño Principal": ["Baño"], "Baño Social": ["Baño"], "Baños (los 2)": ["Baño"],
  "Baños y Labores": ["Baño", "Zona de Labores"], "Sala / Comedor": ["Sala", "Comedor"],
  "Habitación Principal": ["Habitación"], "Habitación Secundaria": ["Habitación"],
};

const categoryGroups: Record<string, readonly string[]> = {
  "Piso y Pared": ["Piso", "Pared"], "Pared / Enchape": ["Pared"],
  "Mesón / Encimera": ["Mesón"], "Mueble Alto / Bajo": ["Muebles"],
  "Mueble de Baño": ["Muebles"], "Sanitario / Lavamanos": ["Aparatos sanitarios"],
  "Carpinteria Metalica": ["Carpintería metálica"], "Pisos": ["Piso"],
};

function headings(value: string, groups: Record<string, readonly string[]>): readonly string[] {
  const label = value.trim();
  return Object.hasOwn(groups, label) ? groups[label] : [label];
}

export function roomSelection(value: string) {
  if (!value) return "";
  const names = headings(value, roomGroups);
  return names.length === 1 && roomHeadings.some(room => room === names[0]) ? names[0] : "";
}

export function roomSources(room: string): string[] {
  if (!room || room === "Todos") return [];
  const selected = headings(room, roomGroups);
  return [...new Set(["Todos", ...selected, ...Object.keys(roomGroups).filter(label =>
    roomGroups[label].some(name => selected.includes(name)))])];
}

export function categorySources(category: string): string[] {
  if (!category) return [];
  const selected = headings(category, categoryGroups);
  return [...new Set([...selected, ...Object.keys(categoryGroups).filter(label =>
    categoryGroups[label].some(name => selected.includes(name)))])];
}

export function categoryOptions(values: string[]) {
  return [...new Set(values.flatMap(value => headings(value, categoryGroups)).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "es"));
}

