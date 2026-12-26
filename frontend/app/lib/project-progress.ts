import { roomProgress, type RoomChoices } from "../../../backend/src/room-progress.ts";
import type { Project, Visit } from "./types.ts";

/** Lo elegido en un ambiente; indefinido mientras no se sabe. */
export type ChoicesOf = (visit: Visit, own?: boolean) => RoomChoices | undefined;

/** Obra gris con metraje: no se mide y espera piso, muros y cielo raso. */
export const byArea = (project: Project) => project.projectType === "obra_gris" && !!project.builderUnitId;

/** «2 de 4 ambientes listos», con el mismo criterio que el plano y la cotización. */
export function projectProgress(project: Project & { readOnly?: boolean }, choicesOf: ChoicesOf) {
  const total = project.visits.length;
  const rooms = project.visits.map(visit => roomProgress(visit, choicesOf(visit, !project.readOnly), byArea(project)));
  const ready = rooms.filter(room => room.state === "ready").length;
  const pending = rooms.some(room => room.state === "unknown");
  return {
    total, ready, pending,
    label: !total ? "Sin ambientes" : pending ? `${total} ${total === 1 ? "ambiente" : "ambientes"}`
      : `${ready} de ${total} ${total === 1 ? "ambiente listo" : "ambientes listos"}`,
  };
}
