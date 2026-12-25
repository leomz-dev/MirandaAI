import type { Visit } from "./types";
import { grossAreas } from "../../../backend/src/general-prices";

/** Superficies brutas, antes de descontar vanos o repartir entre referencias. */
export const roomAreas = (visit: Pick<Visit, "width" | "length" | "wallHeight">) =>
  grossAreas(visit.width, visit.length, visit.wallHeight);
