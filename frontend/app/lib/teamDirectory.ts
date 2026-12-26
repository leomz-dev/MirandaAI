"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readProject, readVisit, type Row } from "./drafts";
import { integrationRequest } from "./integration";
import type { Project, Visit } from "./types";

export type Owner = { owner_id: string; owner_email: string | null };
export type DirectoryProject = Project & { ownerLabel?: string; ownerId?: string; readOnly?: boolean };
type ProjectRow = Row & Owner & { visits: (Row & Pick<Visit, "choices">)[] };
type Page<T> = { items: T[]; next_offset: number | null };

export function ownerLabel(row: Owner) {
  return row.owner_email || "Cuenta " + row.owner_id.slice(0, 8);
}

export async function readTeamPages<T extends { id: string }>(
  client: SupabaseClient, section: "projects" | "quotations", signal: AbortSignal,
) {
  const records = new Map<string, T>();
  let offset = 0;
  for (;;) {
    const page = await integrationRequest<Page<T>>(client, "admin/workspace/" + section + "?offset=" + offset,
      undefined, AbortSignal.any([signal, AbortSignal.timeout(40000)]));
    for (const row of page.items) records.set(row.id, row);
    if (page.next_offset === null) return Array.from(records.values());
    if (!Number.isSafeInteger(page.next_offset) || page.next_offset <= offset) throw new Error("Paginación inválida");
    offset = page.next_offset;
  }
}

// Team records never enter the draft store, local backups, recovery or the autosave queue.
export function useTeamDirectory(client: SupabaseClient, userId: string, email: string | undefined,
  own: Project[], enabled: boolean, view: string) {
  const [rows, setRows] = useState<DirectoryProject[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!enabled) {
      setRows(null);
      setFailed(false);
      setPending(false);
      return;
    }
    const controller = new AbortController();
    setPending(true);
    setFailed(false);
    void readTeamPages<ProjectRow & {id: string}>(client, "projects", controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setRows(data.map(row => ({
          ...readProject(row, row.visits.map(v => ({ ...readVisit(v), choices: v.choices }))),
          ownerId: row.owner_id, ownerLabel: ownerLabel(row), readOnly: row.owner_id !== userId,
        })));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRows(null);
        setFailed(true);
      })
      .finally(() => { if (!controller.signal.aborted) setPending(false); });
    return () => controller.abort();
  }, [client, userId, enabled, view, attempt]);

  const directory = useMemo<DirectoryProject[]>(() => {
    if (!enabled) return own;
    const all = new Map((rows ?? []).map(p => [p.id, p]));
    for (const p of own) {
      if (!all.get(p.id)?.readOnly)
        all.set(p.id, { ...p, ownerId: userId, ownerLabel: email || "Mi cuenta", readOnly: false });
    }
    return Array.from(all.values()).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [email, userId, enabled, own, rows]);
  return { directory, loading: enabled && !failed && (pending || !rows), failed: enabled && failed, reload };
}
