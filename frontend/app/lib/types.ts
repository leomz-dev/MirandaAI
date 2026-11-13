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
  visits: Visit[];
  updatedAt: string;
};

export type View = "Inicio" | "Proyectos" | "Catálogo" | "Cotizaciones" | "Usuarios" | "Ajustes";

export const STORAGE_KEY = "miranda-ai-projects-v1";
export const spaces = ["Cocina", "Baño Principal", "Baño Social", "Baños y Labores", "Baños (los 2)", "Sala / Comedor", "Habitación Principal", "Habitación Secundaria", "Zona de Labores"];
export const emptyVisit = (index: number): Visit => ({ id: crypto.randomUUID(), name: `Ambiente ${index}`, space: "", width: "", length: "", wallHeight: "", plumbing: "", floor: "", lighting: "", photoName: "" });
export const dateLabel = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" }) : "Sin fecha";
export const isVisitComplete = (visit?: Visit) => Boolean(visit?.space && visit.width && visit.length && visit.wallHeight && visit.plumbing && visit.floor && visit.lighting && visit.photoName);
