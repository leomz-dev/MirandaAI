export type Visit = {
  localEditedAt?: number;
  revision?: number;
  dirty?: boolean;
  creation?: Record<string, unknown>;
  id: string;
  name: string;
  space: string;
  width: string;
  length: string;
  wallHeight: string;
  plumbing: string;
  floor: string;
  lighting: string;
  photoName: string;
};

export type Project = {
  localEditedAt?: number;
  revision?: number;
  dirty?: boolean;
  creation?: Record<string, unknown>;
  id: string;
  name: string;
  client: string;
  city: string;
  date: string;
  executionDate?: string;
  /** Ausente mientras la base no admita tipos; equivale a Remodelación. */
  projectType?: string;
  /** Solo en Obra gris: constructora, proyecto de esa constructora y metraje elegido. */
  builderId?: string;
  builderProjectId?: string;
  builderUnitId?: string;
  visits: Visit[];
  updatedAt: string;
};

export type View = "Inicio" | "Proyectos" | "Catálogo" | "Cotizaciones" | "Usuarios" | "Ajustes";

export const STORAGE_KEY = "miranda-ai-projects-v1";
export { roomHeadings as spaces, roomSelection } from "../../../backend/src/catalog-taxonomy";
// Ciudades con tarifas y precios publicados en el motor comercial (transport_rates/price_versions).
export const cities = ["Barranquilla", "Bogotá", "Cali", "Medellín"];
export const emptyVisit = (index: number): Visit => ({ id: crypto.randomUUID(), name: `Ambiente ${index}`, space: "", width: "", length: "", wallHeight: "", plumbing: "", floor: "", lighting: "", photoName: "" });
/** "Ambiente 2" es un nombre automático: el espacio dice más. Los nombres propios ("Alcoba principal") se respetan. */
export const roomTitle = ({ name, space }: { name: string; space: string }) =>
  space && (!name.trim() || /^Ambiente \d+$/i.test(name.trim())) ? space : name || space;
/** Títulos de una lista de ambientes: los repetidos se numeran para no confundirlos. */
export function roomTitles(rooms: { id: string; name: string; space: string }[]) {
  const titles = rooms.map(roomTitle);
  return new Map(rooms.map((room, i) => [room.id, titles.indexOf(titles[i]) === titles.lastIndexOf(titles[i])
    ? titles[i] : `${titles[i]} ${titles.slice(0, i + 1).filter(t => t === titles[i]).length}`]));
}
export const dateLabel = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" }) : "Sin fecha";
export const isVisitComplete = (visit?: Visit) => Boolean(visit?.space && visit.width && visit.length && visit.wallHeight && visit.plumbing && visit.floor && visit.lighting && visit.photoName);
