"use client";
import { useEffect, useRef, useState, type SetStateAction } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { integrationRequest } from "./integration";
type RecordValue<T> = { revision: number; payload: T };
type LocalBackup<T> = {
  savedAt?: number;
  revision?: number;
  expected_revision?: number;
  payload?: T;
};
const content = (value: unknown) =>
  JSON.stringify(value, (key, val) => (key === "revision" ? undefined : val));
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
  const [message, setMessage] = useState(
    "Recuperando el último respaldo de Supabase…",
  );
  const paused = useRef(false);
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
  function setValue(update: SetStateAction<T>) {
    const next =
      typeof update === "function"
        ? (update as (v: T) => T)(current.current)
        : update;
    current.current = next;
    pending.current = true;
    setState(next);
    setDirty(true);
    try {
      checkpoint(next);
      setMessage("Respaldo local actualizado. Guardado automático pendiente…");
    } catch {
      setMessage(
        "No se pudo respaldar en este navegador. Mantén la página abierta.",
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
          pending.current = true;
          setDirty(true);
          setState(old);
          paused.current = !!remote && revision.current !== remote.revision;
          setConflicted(paused.current);
          setMessage(
            paused.current
              ? "El respaldo local y Supabase tienen revisiones distintas. Tu edición se conserva; compara antes de reintentar."
              : "Última edición local recuperada. Se sincronizará automáticamente.",
          );
        } else {
          pending.current = false;
          setDirty(false);
          paused.current = false;
          setConflicted(false);
          revision.current = remote?.revision ?? 0;
          current.current = remote?.payload ?? initial;
          setState(current.current);
          setMessage(
            remote
              ? "Último respaldo recuperado de Supabase."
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
        paused.current = true;
        setMessage(
          e instanceof Error ? e.message : "No se pudo recuperar Supabase.",
        );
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
      checkpoint(sent);
      const result = await integrationRequest<{ record: RecordValue<T> }>(
        client,
        url,
        {
          expected_revision: revision.current,
          payload: JSON.parse(content(sent)),
        },
      );
      revision.current = result.record.revision;
      paused.current = false;
      retry.current = 0;
      if (content(current.current) === content(sent)) {
        pending.current = false;
        setDirty(false);
        clearAcknowledged(sent);
        setMessage("Guardado automático confirmado en Supabase.");
      } else {
        checkpoint(current.current);
        setMessage("Cambios recientes pendientes de sincronizar…");
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : "No se pudo guardar.";
      paused.current =
        /revisión|revisiones|Otro dispositivo|Revisa|sesión|habilit|configurad/i.test(
          text,
        );
      setConflicted(/revisión|revisiones|Otro dispositivo/i.test(text));
      retry.current = Math.min(retry.current + 1, 4);
      setMessage(text + " El respaldo local se conserva.");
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
      paused.current = false;
      setConflicted(false);
      setWake((v) => v + 1);
      setMessage(
        keepLocal
          ? "Tu edición se enviará sobre la revisión que acabas de confirmar."
          : "Última versión de Supabase recuperada.",
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudo comparar.");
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
    resolve,
    reload: () => setReload((v) => v + 1),
    save: () => {
      paused.current = false;
      return save();
    },
    revision: revision.current,
  };
}
