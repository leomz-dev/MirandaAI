import type { Visit } from "./types";

/** Superficies brutas, antes de descontar vanos o repartir entre referencias. */
export function roomAreas(visit: Pick<Visit, "width" | "length" | "wallHeight">) {
  const width = Number(visit.width), length = Number(visit.length), height = Number(visit.wallHeight);
  const footprint = width > 0 && length > 0;
  return {
    Piso: footprint ? width * length : 0,
    Paredes: footprint && height > 0 ? 2 * (width + length) * height : 0,
  };
}
