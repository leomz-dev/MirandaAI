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
  validPhotoName,
  saveDrafts,
} from "./drafts";
import {
  acknowledge,
  decodeBackup,
  latestBackups,
  pending,
  stampEdits,
} from "./backup";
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
  const [initialized, setInitialized] = useState(false);
  const lastError = useRef("");
  const paused = useRef(false);
  const retryAt = useRef(0);
  const failures = useRef(0);
  const [wake, setWake] = useState(0);
  const latestRun = useRef<() => Promise<void>>(async () => {});

  function store(next: Project[]) {
    // Fail closed before sending data if the durable checkpoint cannot be written.
    localStorage.setItem(
      key.current,
      JSON.stringify({ version: 3, savedAt: Date.now(), projects: next }),
    );
    state.current = next;
    if (alive.current) setState(next);
  }
  function edit(updater: (old: Project[]) => Project[]) {
    if (!ready) return;
    const next = stampEdits(state.current, updater(state.current));
    retryAt.current = 0;
    if (lastError.current === "validation_error") paused.current = false;
    try {
      store(next);
      setMessage(
        "Cambios respaldados en este navegador. Guardado automático pendiente…",
      );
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
      const prefixes = [
        `miranda-drafts-v2:${userId}:`,
        `miranda-drafts-v3:${userId}:`,
      ];
      key.current = prefixes[1] + tabId;
      const keys = Object.keys(localStorage).filter((k) =>
        prefixes.some((prefix) => k.startsWith(prefix)),
      );
      const backups = [];
      let damaged = 0;
      for (const source of keys) {
        try {
          backups.push(decodeBackup(localStorage.getItem(source)!));
        } catch {
          damaged++;
        }
      }
      state.current = latestBackups(backups);
      setState(state.current);
      setRecoveries(keys.filter((k) => k !== key.current));
      if (damaged)
        setMessage(
          "Se omitieron respaldos dañados, conservados sin sobrescribir.",
        );
      setReady(true);
      setMessage(
        "Últimos respaldos de este usuario recuperados. Consultando Supabase…",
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
        const eligible = state.current.filter(
          (p) =>
            pending(p) &&
            !!p.name.trim() &&
            !!p.client.trim() &&
            !!p.city.trim() &&
            /^\d{4}-\d{2}-\d{2}$/.test(p.date) &&
            p.visits.every(
              (v) => !!v.name.trim() && validPhotoName(v.photoName),
            ),
        );
        if (!eligible.length) throw new DraftError("validation_error");
        const sent = structuredClone(eligible);
        await saveDrafts(api, sent, (checkpoint) =>
          store(acknowledge(state.current, sent, checkpoint)),
        );
        failures.current = 0;
        retryAt.current = 0;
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
      const status =
        e instanceof DraftError ? e.status : "network_or_schema_error";
      lastError.current = status;
      paused.current = status !== "network_or_schema_error";
      if (!paused.current)
        retryAt.current =
          Date.now() +
          Math.min(30000, 2000 * 2 ** Math.min(failures.current++, 4));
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
            .eq("owner_id", userId)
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
      if (alive.current) {
        setBusy(false);
        setInitialized(true);
        setWake((v) => v + 1);
      }
    }
  }
  latestRun.current = () => run(true);
  const latestRefresh = useRef(() => run(false));
  latestRefresh.current = () => run(false);
  useEffect(() => {
    if (
      !ready ||
      !initialized ||
      busy ||
      conflict ||
      paused.current ||
      !projects.some(pending)
    )
      return;
    const timer = window.setTimeout(
      () => {
        if (navigator.onLine) void latestRun.current();
      },
      Math.max(1200, retryAt.current - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [projects, ready, initialized, busy, conflict, wake]);
  useEffect(() => {
    const online = () => {
      if (!paused.current) {
        retryAt.current = 0;
        setWake((v) => v + 1);
      }
    };
    const sync = (e: StorageEvent) => {
      if (
        !e.key?.startsWith(`miranda-drafts-v3:${userId}:`) ||
        e.key === key.current ||
        !e.newValue
      )
        return;
      try {
        const next = latestBackups([
          { savedAt: Date.now(), projects: state.current },
          decodeBackup(e.newValue),
        ]);
        state.current = next;
        setState(next);
      } catch {}
    };
    const focus = () => {
      if (!running.current) void latestRefresh.current();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("online", online);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", focus);
    };
  }, [userId]);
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
    paused.current = false;
    retryAt.current = 0;
    setConflict(null);
    setWake((v) => v + 1);
  }
  function recover(source: string) {
    if (!recoveries.includes(source)) return;
    try {
      const recovered = decodeBackup(
        localStorage.getItem(source) ?? "[]",
      ).projects;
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
    save: () => {
      paused.current = false;
      retryAt.current = 0;
      return run(true);
    },
  };
}
