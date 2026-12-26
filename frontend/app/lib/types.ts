import type { RoomChoices } from "../../../backend/src/room-progress";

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
  /** Solo en proyectos de otra cuenta, que se consultan sin abrirlos. */
  choices?: RoomChoices;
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
export { roomTitle, roomTitles } from "../../../backend/src/project-scope";
export { dateLabel } from "../../../backend/src/quotation-format";
export const isVisitComplete = (visit?: Visit) => Boolean(visit?.space && visit.width && visit.length && visit.wallHeight && visit.plumbing && visit.floor && visit.lighting && visit.photoName);
