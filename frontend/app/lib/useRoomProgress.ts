"use client";
import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { roomChoices, type RoomChoices } from "../../../backend/src/room-progress";
import { integrationRequest } from "./integration";
import type { ChoicesOf } from "./project-progress";
import type { Visit } from "./types";

type Known = Record<string, RoomChoices>;
const nothing = roomChoices(null);

/**
 * Lo elegido en cada ambiente propio. Se consulta al entrar y cada vez que cambia `moment`;
 * el ambiente abierto avisa de sus guardados con `report`.
 */
export function useRoomProgress(client: SupabaseClient, moment: string) {
  const [known, setKnown] = useState<Known>({});
  /** Ya respondió el servidor: hasta entonces un ambiente ausente no está vacío, no se sabe. */
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      clearTimeout(timer);
      integrationRequest<Known>(client, "rooms/progress").then(data => {
        if (!active) return;
        setKnown(data);
        setAnswered(true);
      }, () => { if (active) timer = setTimeout(load, 20000); });
    };
    load();
    window.addEventListener("online", load);
    return () => { active = false; clearTimeout(timer); window.removeEventListener("online", load); };
  }, [client, moment]);
  const report = useCallback((id: string, choices: RoomChoices) => setKnown(old =>
    JSON.stringify(old[id]) === JSON.stringify(choices) ? old : { ...old, [id]: choices }), []);
  // Los ambientes de otras cuentas no están en esta respuesta: traen su avance o no se sabe.
  const choicesOf: ChoicesOf = useCallback((visit: Visit, own = true) =>
    visit.choices ?? known[visit.id] ?? (!visit.revision || (answered && own) ? nothing : undefined), [known, answered]);
  return { choicesOf, report };
}
