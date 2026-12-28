"use client";
import { useEffect, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Spread } from "../../../backend/src/shared-finishes";
import { integrationRequest } from "./integration";
import { hasRoomBackup, roomBackupKey, settled, sharedWorkKey, track } from "./room-backup";
import type { Project } from "./types";

/**
 * Los ambientes que se crean o se miden después de elegir el piso y las paredes también los llevan.
 * El que está abierto se completa en su pantalla; los demás, aquí, sin tener que abrirlos.
 */
export function useSharedFinishes({ client, userId, project, open, quoteOpen, onFilled }: {
  client: SupabaseClient;
  userId: string;
  project: Project;
  open?: string;
  quoteOpen: boolean;
  onFilled: (spread: Spread) => void;
}) {
  const filled = useRef(onFilled);
  filled.current = onFilled;
  const ids = project.visits.filter(v => v.revision).map(v => v.id);
  const saved = project.visits.filter(v => v.revision && !v.dirty && v.space).map(v => `${v.id}:${v.revision}`).join();
  const ready = ids.length > 1 && !!project.revision && !project.dirty;
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const timer = setTimeout(async () => {
      await Promise.all(ids.map(id => settled(roomBackupKey(userId, id))));
      if (!active) return;
      // Un ambiente con cambios sin enviar los guarda primero: completarlo ahora dejaría dos versiones.
      const skip = ids.filter(id => id === open || hasRoomBackup(userId, id));
      await track(sharedWorkKey(userId, project.id), integrationRequest<Spread>(client, "rooms/sync", { project_id: project.id, skip }))
        .then(spread => { if (Object.keys(spread.rooms).length) filled.current(spread); })
        // Sin respuesta no se pierde nada: se repite con el siguiente cambio o al abrir la cotización.
        .catch(() => {});
    }, quoteOpen ? 0 : 1200);
    return () => { active = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, userId, project.id, saved, ready, open, quoteOpen]);
}
