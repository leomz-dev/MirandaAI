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
  const status = error instanceof DraftError ? error.status : "offline";
  return (
    (
      {
        schema_not_ready:
          "Por ahora no se puede guardar. Tus cambios siguen en este dispositivo; avisa a un administrador.",
        revision_conflict:
          "Otro dispositivo cambió este proyecto. Tus cambios siguen aquí: elige con cuál versión seguir.",
        IDEMPOTENCY_KEY_REUSED:
          "No se pudo crear el proyecto. Tus cambios siguen en este dispositivo; avisa a un administrador.",
        not_found: "Ese proyecto no está disponible para tu cuenta.",
        validation_error:
          "Hay un dato que no se puede guardar. Revisa los campos obligatorios, las fechas y las medidas.",
        unauthenticated:
          "Vuelve a iniciar sesión para guardar. Tus cambios siguen en este dispositivo.",
        offline: "Sin conexión. Tus cambios siguen guardados en este dispositivo.",
        network_or_schema_error:
          "El servicio no respondió. Tus cambios siguen guardados en este dispositivo y lo reintentamos en unos segundos.",
      } as Record<string, string>
    )[status] ?? "No se pudo guardar. Tus cambios siguen en este dispositivo."
  );
};
export const SAVED = "Cambios guardados";
const SAVING = "Guardando tus cambios…";
const NO_SPACE = "Este dispositivo no tiene espacio para guardar una copia. No cierres la página hasta que diga «Cambios guardados».";
/** Fallos que se resuelven solos al reintentar. */
const passing = (status: string) => ["offline", "network_or_schema_error"].includes(status);
export function useDrafts(client: SupabaseClient, userId: string) {
  const [projects, setState] = useState<Project[]>([]);
  const state = useRef<Project[]>([]);
  const key = useRef("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [message, setMessage] = useState("");
  /** El guardado automático se detuvo: hay que reintentar a mano. */
  const [failed, setFailed] = useState(false);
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

  /** No cupo la copia de este dispositivo: lo único que protege los cambios es enviarlos. */
  const full = useRef(false);
  /** Aviso del fallo que detuvo el guardado: sigue a la vista hasta resolverlo. */
  const stopped = useRef("");

  function store(next: Project[]) {
    try {
      localStorage.setItem(
        key.current,
        JSON.stringify({ version: 3, savedAt: Date.now(), projects: next }),
      );
      full.current = false;
    } catch {
      full.current = true;
    }
    state.current = next;
    if (alive.current) setState(next);
  }
  /** El estado real: lo pendiente detenido no se anuncia como si se estuviera guardando. */
  function announce() {
    if (!alive.current) return;
    const waiting = state.current.some(pending);
    const held = waiting && paused.current;
    setFailed(held);
    setMessage(!waiting ? SAVED : held ? stopped.current : full.current ? NO_SPACE
      : navigator.onLine ? SAVING : errorMessage(null));
  }
  function edit(updater: (old: Project[]) => Project[]) {
    if (!ready) return;
    retryAt.current = 0;
    if (lastError.current === "validation_error") paused.current = false;
    store(stampEdits(state.current, updater(state.current)));
    announce();
  }
  async function requireSession() {
    const { data, error } = await client.auth.getUser();
    // Sin red no se puede comprobar la sesión, que no es lo mismo que haberla perdido.
    if (error?.name === "AuthRetryableFetchError") throw new DraftError("offline");
    if (error || data.user?.id !== userId) throw new DraftError("unauthenticated");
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
          "Una copia de este dispositivo no se pudo leer. Se conserva sin cambios.",
        );
      setReady(true);
      setMessage(
        "Buscando lo último que guardaste…",
      );
    } catch {
      setMessage(
        "No se pudo leer la copia de este dispositivo. No se reemplazará; revisa el almacenamiento del navegador.",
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
    if (save || !paused.current) setMessage(save ? SAVING : "Cargando proyectos…");
    try {
      await requireSession();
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
        // Actualizar trae solo la primera página: las demás ya cargadas siguen contando.
        const last = page.length < PROJECT_PAGE_SIZE;
        if (more || last || offset.current <= PROJECT_PAGE_SIZE) {
          offset.current = start + page.length;
          setHasMore(!last);
        }
        // El servicio volvió a aceptar a esta cuenta: lo pendiente se envía solo.
        if (["unauthenticated", "schema_not_ready"].includes(lastError.current)) paused.current = false;
      }
      announce();
    } catch (e) {
      const status = e instanceof DraftError ? e.status : "offline";
      // Un fallo al actualizar no reanuda lo que el servidor ya había rechazado.
      const held = !save && paused.current && state.current.some(pending);
      if (!held) {
        lastError.current = status;
        paused.current = !passing(status);
        stopped.current = passing(status) && full.current && state.current.some(pending) ? NO_SPACE : errorMessage(e);
      }
      if (!paused.current)
        retryAt.current =
          Date.now() +
          Math.min(30000, 2000 * 2 ** Math.min(failures.current++, 4));
      if (alive.current) {
        setMessage(stopped.current);
        setFailed(true);
      }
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
              "Otro dispositivo cambió este proyecto y no se pudo cargar esa versión. Reintenta cuando vuelva la conexión.",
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
      await requireSession();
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
      announce();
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
        "Esa versión ya no está disponible. Descarga una copia de tus cambios antes de seguir.",
      );
      return;
    }
    paused.current = false;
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
      setMessage("No se pudo leer esa copia. Se conserva sin cambios.");
    }
  }
  return {
    projects,
    edit,
    ready,
    busy,
    message,
    failed,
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
