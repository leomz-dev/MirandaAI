"use client";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "./types";
import {
  DraftError,
  listDrafts,
  reconcile,
  mergePage,
  PROJECT_PAGE_SIZE,
  parseDrafts,
  saveDrafts,
} from "./drafts";
import { draftApi } from "./supabase";

export const errorMessage = (error: unknown) => {
  const status =
    error instanceof DraftError ? error.status : "network_or_schema_error";
  return (
    (
      {
        schema_not_ready:
          "El esquema de desarrollo no está listo: faltan tablas, columnas o funciones de borrador. Tu edición se conserva localmente. Verifica las migraciones antes de reintentar.",
        revision_conflict:
          "Conflicto de revisión. Tu edición sigue intacta. Compara con el servidor antes de resolver.",
        IDEMPOTENCY_KEY_REUSED:
          "El UUID ya existe con otro contenido. Borrador conservado; requiere revisión, no se sobrescribió.",
        not_found: "Registro no disponible o sin permiso. Borrador conservado.",
        validation_error:
          "Datos no válidos. Revisa campos obligatorios, fecha y nombre de foto.",
        unauthenticated:
          "La sesión no es válida. Vuelve a iniciar sesión para recuperar tu borrador.",
        network_or_schema_error:
          "No se pudo completar la operación. Revisa conexión y esquema de desarrollo. El borrador se conserva.",
      } as Record<string, string>
    )[status] ?? "Respuesta inesperada. Borrador conservado."
  );
};
export function useDrafts(client: SupabaseClient, userId: string) {
  const [projects, setState] = useState<Project[]>([]);
  const state = useRef<Project[]>([]);
  const key = useRef("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState<{
    id: string;
    remote: Project[];
  } | null>(null);
  const [recoveries, setRecoveries] = useState<string[]>([]);
  const alive = useRef(true);
  const [hasMore, setHasMore] = useState(false);
  const offset = useRef(0);
  const api = draftApi(client, userId);
  function store(next: Project[]) {
    // Fail closed before sending data if the durable checkpoint cannot be written.
    localStorage.setItem(key.current, JSON.stringify(next));
    state.current = next;
    if (alive.current) setState(next);
  }
  function edit(updater: (old: Project[]) => Project[]) {
    if (running.current || !ready) return;
    const next = updater(state.current);
    try {
      store(next);
      setMessage("Cambios locales pendientes de enviar.");
    } catch {
      state.current = next;
      setState(next);
      setMessage(
        "No se pudo respaldar el borrador. No cierres esta pestaña; exporta una copia antes de continuar.",
      );
    }
  }
  useEffect(() => {
    alive.current = true;
    try {
      let tabId = sessionStorage.getItem("miranda-tab");
      if (!tabId) {
        tabId = crypto.randomUUID();
        sessionStorage.setItem("miranda-tab", tabId);
      }
      const prefix = `miranda-drafts-v2:${userId}:`;
      key.current = prefix + tabId;
      const raw = localStorage.getItem(key.current);
      state.current = raw ? parseDrafts(raw) : [];
      setState(state.current);
      setRecoveries(
        Object.keys(localStorage).filter(
          (k) => k.startsWith(prefix) && k !== key.current,
        ),
      );
      setReady(true);
      setMessage(
        "Borrador local recuperado. Carga el listado del servidor para consultar otros proyectos.",
      );
    } catch {
      setMessage(
        "No se pudo leer el respaldo local. No se sobrescribirá; revisa el almacenamiento del navegador.",
      );
    }
    return () => {
      alive.current = false;
    };
  }, [userId]);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (
        state.current.some(
          (p) =>
            p.dirty ||
            !p.revision ||
            p.visits.some((v) => v.dirty || !v.revision),
        )
      )
        e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);
  async function run(save: boolean, more = false) {
    if (running.current || !ready) return;
    running.current = true;
    setBusy(true);
    setMessage(save ? "Guardando en el servidor…" : "Cargando proyectos…");
    try {
      const { data, error } = await client.auth.getUser();
      if (error || data.user?.id !== userId)
        throw new DraftError("unauthenticated");
      if (save) {
        await saveDrafts(api, state.current, store);
        setConflict(null);
      } else {
        const start = more ? offset.current : 0;
        const page = await listDrafts(api, start);
        store(mergePage(state.current, page));
        offset.current = start + page.length;
        setHasMore(page.length === PROJECT_PAGE_SIZE);
      }
      if (alive.current)
        setMessage(
          save
            ? "Guardado confirmado por el servidor."
            : "Listado actualizado; las ediciones locales se conservaron.",
        );
    } catch (e) {
      if (alive.current) setMessage(errorMessage(e));
      if (e instanceof DraftError && e.status === "revision_conflict" && e.id) {
        try {
          // Fetch only the conflicting project's rows, including projects beyond page 1.
          const localProject = state.current.find(
            (p) => p.id === e.id || p.visits.some((v) => v.id === e.id),
          );
          const { data: row, error } = await client
            .from("projects")
            .select("*")
            .eq("id", localProject?.id)
            .single();
          if (error || !row) throw new Error("unavailable");
          const { readProject, readVisit } = await import("./drafts");
          const remote = [
            readProject(
              row,
              (await api.list("project_visits", row.id)).map(readVisit),
            ),
          ];
          if (alive.current) setConflict({ id: e.id, remote });
        } catch {
          if (alive.current)
            setMessage(
              "Conflicto confirmado. No se pudo cargar la comparación; reintenta guardar cuando vuelva la conexión.",
            );
        }
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function loadProject(id: string) {
    if (running.current || !ready) return;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      setMessage("El enlace del proyecto no es válido.");
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError || auth.user?.id !== userId)
        throw new DraftError("unauthenticated");
      const { data: row, error } = await client
        .from("projects")
        .select("*")
        .eq("id", id)
        .eq("owner_id", userId)
        .single();
      if (error || !row) throw new DraftError("not_found");
      const { readProject, readVisit } = await import("./drafts");
      store(
        mergePage(state.current, [
          readProject(
            row,
            (await api.list("project_visits", id)).map(readVisit),
          ),
        ]),
      );
      setMessage(
        "Proyecto del enlace recuperado; las ediciones locales se conservaron.",
      );
    } catch (error) {
      if (alive.current) setMessage(errorMessage(error));
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function resolve(keepLocal: boolean) {
    if (!conflict || busy) return;
    const remoteProject = conflict.remote.find((p) => p.id === conflict.id);
    const remoteVisit = conflict.remote
      .flatMap((p) => p.visits)
      .find((v) => v.id === conflict.id);
    if (!remoteProject && !remoteVisit) {
      setMessage(
        "El registro ya no está disponible. Conserva o exporta el borrador.",
      );
      return;
    }
    edit((old) =>
      old.map((p) =>
        p.id === conflict.id && remoteProject
          ? {
              ...(keepLocal
                ? { ...p, revision: remoteProject.revision, dirty: true }
                : remoteProject),
              visits: p.visits,
            }
          : {
              ...p,
              visits: p.visits.map((v) =>
                v.id === conflict.id && remoteVisit
                  ? keepLocal
                    ? { ...v, revision: remoteVisit.revision, dirty: true }
                    : remoteVisit
                  : v,
              ),
            },
      ),
    );
    setConflict(null);
  }
  function recover(source: string) {
    try {
      const recovered = parseDrafts(localStorage.getItem(source) ?? "[]");
      edit((old) => reconcile(recovered, old));
    } catch {
      setMessage("No se pudo leer ese respaldo. Se conserva sin cambios.");
    }
  }
  return {
    projects,
    edit,
    ready,
    busy,
    message,
    hasMore,
    loadProject,
    loadMore: () => run(false, true),
    conflict,
    resolve,
    recoveries,
    recover,
    refresh: () => run(false),
    save: () => run(true),
  };
}
