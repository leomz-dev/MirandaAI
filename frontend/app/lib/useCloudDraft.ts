"use client";
import { useEffect, useRef, useState, type SetStateAction } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { errorCode, errorText, integrationRequest, isFinal } from "./integration";
type RecordValue<T> = { revision: number; payload: T };
type LocalBackup<T> = {
  savedAt?: number;
  revision?: number;
  expected_revision?: number;
  payload?: T;
};
/** La base devuelve las claves en otro orden: se compara por contenido. */
export const stable = (value: unknown, skip?: string) => JSON.stringify(value ?? null, (key, v) =>
  skip && key === skip ? undefined : v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const content = (value: unknown) => stable(value, "revision");
export function useCloudDraft<T extends object>(
  client: SupabaseClient,
  kind: string,
  id: string,
  backupKey: string,
  initial: T,
  valid: (v: T) => boolean,
  enabled = true,
) {
  const [value, setState] = useState(initial);
  const current = useRef(initial);
  const revision = useRef(0);
  const [dirty, setDirty] = useState(false);
  const pending = useRef(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const running = useRef(false);
  const [assets, setAssets] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);
  const loaded = useRef(false);
  const [conflicted, setConflicted] = useState(false);
  /** El último guardado falló: mientras tanto se puede reintentar a mano. */
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState(
    "Buscando lo último que guardaste…",
  );
  /** Motivo por el que repetir el guardado no sirve. Vacío si se guarda solo. */
  const paused = useRef("");
  const retry = useRef(0);
  const [wake, setWake] = useState(0);
  const mounted = useRef(true);
  const validate = useRef(valid);
  validate.current = valid;
  const generation = useRef(0);
  const url = `drafts/${kind}/${encodeURIComponent(id)}`;
  const journal = useRef(backupKey);
  function readLocal(): LocalBackup<T> | null {
    const keys = Object.keys(localStorage).filter(
      (k) => k === backupKey || k.startsWith(backupKey + ":tab:"),
    );
    const backups = keys.flatMap((k) => {
      try {
        return [JSON.parse(localStorage.getItem(k)!) as LocalBackup<T>];
      } catch {
        return [];
      }
    });
    return (
      backups.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0] ?? null
    );
  }
  function clearAcknowledged(sent: T) {
    for (const key of Object.keys(localStorage).filter(
      (k) => k === backupKey || k.startsWith(backupKey + ":tab:"),
    )) {
      try {
        const local = JSON.parse(localStorage.getItem(key)!);
        if (content(local.payload ?? local) === content(sent))
          localStorage.removeItem(key);
      } catch {}
    }
  }
  function checkpoint(next: T, expected = revision.current) {
    localStorage.setItem(
      journal.current,
      JSON.stringify({
        version: 3,
        savedAt: Date.now(),
        expected_revision: expected,
        payload: next,
      }),
    );
  }
  /** La copia más reciente pasa a esta pestaña y las demás se archivan: si quedaran, volverían como un conflicto después de guardar otra cosa. */
  function adopt(next: T) {
    try {
      checkpoint(next);
      for (const key of Object.keys(localStorage)) {
        if (key === journal.current || (key !== backupKey && !key.startsWith(backupKey + ":tab:"))) continue;
        const raw = localStorage.getItem(key)!;
        const copy = JSON.parse(raw);
        if (content(copy.payload ?? copy) !== content(next))
          localStorage.setItem(`${backupKey}:conflict:${Date.now()}:${crypto.randomUUID()}`, raw);
        localStorage.removeItem(key);
      }
    } catch {}
  }
  function setValue(update: SetStateAction<T>) {
    const next =
      typeof update === "function"
        ? (update as (v: T) => T)(current.current)
        : update;
    current.current = next;
    pending.current = true;
    setState(next);
    setDirty(true);
    // El servidor rechazó un dato: al corregirlo se vuelve a intentar.
    if (paused.current.startsWith("INVALID")) paused.current = "";
    try {
      checkpoint(next);
      if (!paused.current) {
        setMessage("Guardando…");
        setFailed(false);
      }
    } catch {
      setMessage(
        "Este dispositivo no tiene espacio para guardar. Mantén la página abierta.",
      );
    }
  }
  useEffect(() => {
    mounted.current = true;
    let tabId = sessionStorage.getItem("miranda-tab");
    if (!tabId) {
      tabId = crypto.randomUUID();
      sessionStorage.setItem("miranda-tab", tabId);
    }
    journal.current = backupKey + ":tab:" + tabId;
    if (!enabled) return;
    const gen = ++generation.current;
    setLoading(true);
    void (async () => {
      try {
        const result = await integrationRequest<{
          record: RecordValue<T> | null;
          reference_urls?: Record<string, string>;
        }>(client, url);
        if (!mounted.current || gen !== generation.current) return;
        setAssets(result.reference_urls ?? {});
        loaded.current = true;
        const remote = result.record;
        let local: LocalBackup<T> | null = null;
        try {
          local = readLocal();
        } catch {}
        const old = local
          ? (local.payload ??
            (typeof local.revision === "number"
              ? (local as unknown as T)
              : null))
          : null;
        if (old && content(old) !== content(remote?.payload ?? initial)) {
          current.current = old;
          revision.current = local?.expected_revision ?? local?.revision ?? 0;
          adopt(old);
          pending.current = true;
          setDirty(true);
          setState(old);
          paused.current = remote && revision.current !== remote.revision ? "REVISION_CONFLICT" : "";
          setConflicted(!!paused.current);
          setMessage(
            paused.current
              ? "Hay dos versiones distintas. La tuya se conserva: elige con cuál seguir."
              : "Recuperamos tu última edición. Se guardará sola.",
          );
        } else {
          pending.current = false;
          setDirty(false);
          paused.current = "";
          setConflicted(false);
          revision.current = remote?.revision ?? 0;
          current.current = remote?.payload ?? initial;
          setState(current.current);
          setMessage(
            remote
              ? "Guardado"
              : "Sin cambios pendientes.",
          );
          if (local) clearAcknowledged(current.current);
        }
      } catch (e) {
        if (!mounted.current || gen !== generation.current) return;
        try {
          const local = readLocal();
          if (local) {
            current.current = (local.payload ?? local) as unknown as T;
            revision.current = local.expected_revision ?? local.revision ?? 0;
            setState(current.current);
            pending.current = true;
            setDirty(true);
          }
        } catch {}
        paused.current = errorCode(e) || "UNKNOWN";
        setMessage(errorText(e, "No se pudo consultar lo guardado."));
      } finally {
        if (mounted.current && gen === generation.current) setLoading(false);
      }
    })();
    return () => {
      mounted.current = false;
      if (pending.current && !paused.current) void latestSave.current();
    };
  }, [url, backupKey, enabled, reload]);
  async function save() {
    if (
      running.current ||
      loading ||
      !pending.current ||
      !validate.current(current.current)
    )
      return;
    running.current = true;
    setSaving(true);
    const sent = structuredClone(current.current);
    try {
      // Sin espacio para la copia se envía igual: el servidor es quien la confirma.
      try { checkpoint(sent); } catch {}
      const result = await integrationRequest<{ record: RecordValue<T> }>(
        client,
        url,
        {
          expected_revision: revision.current,
          payload: JSON.parse(content(sent)),
        },
      );
      revision.current = result.record.revision;
      paused.current = "";
      retry.current = 0;
      setFailed(false);
      if (content(current.current) === content(sent)) {
        pending.current = false;
        setDirty(false);
        clearAcknowledged(sent);
        setMessage("Guardado");
      } else {
        try { checkpoint(current.current); } catch {}
        setMessage("Guardando los últimos cambios…");
      }
    } catch (e) {
      const code = errorCode(e);
      // Reintentar solo sirve si falló la conexión o el servicio, no si el servidor rechazó los datos.
      paused.current = isFinal(code) ? code : "";
      setConflicted(/REVISION_CONFLICT$/.test(code));
      setFailed(true);
      retry.current = Math.min(retry.current + 1, 4);
      setMessage(errorText(e, "No se pudo guardar. Lo reintentamos en unos segundos."));
    } finally {
      running.current = false;
      if (mounted.current) {
        setSaving(false);
        setWake((v) => v + 1);
      }
    }
  }
  const latestSave = useRef(save);
  latestSave.current = save;
  useEffect(() => {
    if (loading || saving || !dirty || paused.current || !valid(value)) return;
    const timer = setTimeout(
      () => {
        if (navigator.onLine) void latestSave.current();
      },
      retry.current ? Math.min(30000, 2000 * 2 ** retry.current) : 1200,
    );
    return () => clearTimeout(timer);
  }, [value, loading, saving, dirty, wake]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (pending.current) e.preventDefault();
    };
    const online = () => {
      if (!loaded.current) setReload((v) => v + 1);
      else setWake((v) => v + 1);
    };
    const focus = () => {
      if (!pending.current) setReload((v) => v + 1);
    };
    window.addEventListener("focus", focus);
    window.addEventListener("beforeunload", before);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("beforeunload", before);
      window.removeEventListener("online", online);
      window.removeEventListener("focus", focus);
    };
  }, []);
  async function resolve(keepLocal: boolean) {
    try {
      const result = await integrationRequest<{
        record: RecordValue<T> | null;
      }>(client, url);
      if (!result.record) return;
      localStorage.setItem(
        backupKey + ":conflict:" + Date.now(),
        JSON.stringify({
          expected_revision: revision.current,
          payload: current.current,
        }),
      );
      revision.current = result.record.revision;
      if (keepLocal) {
        checkpoint(current.current);
        pending.current = true;
        setDirty(true);
      } else {
        current.current = result.record.payload;
        setState(current.current);
        pending.current = false;
        setDirty(false);
        for(const key of Object.keys(localStorage).filter(k=>k===backupKey||k.startsWith(backupKey+':tab:'))){
          const raw=localStorage.getItem(key);
          if(raw)localStorage.setItem(backupKey+':conflict:'+Date.now()+':'+crypto.randomUUID(),raw);
          localStorage.removeItem(key);
        }
      }
      paused.current = "";
      setConflicted(false);
      setFailed(false);
      setWake((v) => v + 1);
      setMessage(
        keepLocal
          ? "Guardando tu versión…"
          : "Seguimos con la versión guardada.",
      );
    } catch (e) {
      setMessage(errorText(e, "No se pudieron comparar las versiones."));
    }
  }
  return {
    value,
    setValue,
    dirty,
    loading,
    /** Ya se consultó Supabase al menos una vez: las recargas posteriores no bloquean la edición. */
    ready: loaded.current,
    saving,
    message,
    assets,
    conflicted,
    failed,
    resolve,
    reload: () => setReload((v) => v + 1),
    save: () => {
      paused.current = "";
      return save();
    },
    revision: revision.current,
  };
}
