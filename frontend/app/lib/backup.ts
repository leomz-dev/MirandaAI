import type { Project, Visit } from "./types.ts";
import {
  parseDrafts,
  projectPayload,
  visitPayload,
  samePayload,
} from "./drafts.ts";
export const pending = (p: Project) =>
  !!(p.dirty || !p.revision || p.visits.some((v) => v.dirty || !v.revision));
export type Backup = { savedAt: number; projects: Project[] };
export function decodeBackup(raw: string): Backup {
  const value = JSON.parse(raw);
  return Array.isArray(value)
    ? { savedAt: 0, projects: parseDrafts(raw) }
    : {
        savedAt: Number(value.savedAt) || 0,
        projects: parseDrafts(JSON.stringify(value.projects)),
      };
}
/** Recover each entity independently: a recent partial page must never hide other projects. */
export function latestBackups(backups: Backup[]): Project[] {
  const projects = new Map<string, { p: Project; time: number }>();
  const visits = new Map<string, Map<string, { v: Visit; time: number }>>();
  for (const backup of backups)
    for (const p of backup.projects) {
      const fallback = backup.savedAt || Date.parse(p.updatedAt) || 0;
      const time = p.localEditedAt ?? fallback;
      const old = projects.get(p.id);
      if (!old || prefer(p, old.p, time, old.time, projectPayload))
        projects.set(p.id, { p, time });
      const group = visits.get(p.id) ?? new Map();
      visits.set(p.id, group);
      for (const v of p.visits) {
        const t = v.localEditedAt ?? fallback;
        const prev = group.get(v.id);
        if (!prev || prefer(v, prev.v, t, prev.time, visitPayload))
          group.set(v.id, { v, time: t });
      }
    }
  return [...projects.values()].map(({ p }) => ({
    ...p,
    visits: [...(visits.get(p.id)?.values() ?? [])].map(({ v }) => v),
  }));
}
function prefer<
  T extends { revision?: number; dirty?: boolean; localEditedAt?: number },
>(
  a: T,
  b: T,
  at: number,
  bt: number,
  payload: (v: T) => Record<string, unknown>,
) {
  const same = samePayload(payload(a), payload(b));
  if (same && a.revision !== b.revision)
    return (a.revision ?? 0) > (b.revision ?? 0);
  if ((a.dirty || !a.revision) !== (b.dirty || !b.revision)) {
    const clean = a.dirty || !a.revision ? b : a,
      dirty = a.dirty || !a.revision ? a : b;
    const dirtyTime = dirty.localEditedAt ?? (dirty === a ? at : bt);
    if (
      clean.localEditedAt !== undefined &&
      clean.localEditedAt >= dirtyTime &&
      (clean.revision ?? 0) > (dirty.revision ?? 0)
    )
      return a === clean;
    return !!(a.dirty || !a.revision);
  }
  if (a.dirty || !a.revision) return at >= bt;
  return (a.revision ?? 0) === (b.revision ?? 0)
    ? at >= bt
    : (a.revision ?? 0) > (b.revision ?? 0);
}
export function stampEdits(
  previous: Project[],
  next: Project[],
  now = Date.now(),
): Project[] {
  return next.map((p) => {
    const old = previous.find((v) => v.id === p.id);
    const changed =
      !old || !samePayload(projectPayload(p), projectPayload(old));
    return {
      ...p,
      localEditedAt: changed
        ? Math.max(now, (old?.localEditedAt ?? 0) + 1)
        : p.localEditedAt,
      visits: p.visits.map((v) => {
        const before = old?.visits.find((b) => b.id === v.id);
        return {
          ...v,
          localEditedAt:
            !before || !samePayload(visitPayload(v), visitPayload(before))
              ? Math.max(now, (before?.localEditedAt ?? 0) + 1)
              : v.localEditedAt,
        };
      }),
    };
  });
}
/** A network acknowledgement updates revision metadata, never keystrokes made in flight. */
export function acknowledge(
  current: Project[],
  sent: Project[],
  checkpoint: Project[],
): Project[] {
  function merge<T extends Project | Visit>(
    now: T,
    before: T | undefined,
    confirmed: T | undefined,
    payload: (v: T) => Record<string, unknown>,
  ): T {
    if (!before || !confirmed) return now;
    if (samePayload(payload(now), payload(before)))
      return { ...confirmed, localEditedAt: now.localEditedAt };
    const result = { ...now, revision: confirmed.revision, dirty: true };
    if (confirmed.creation) result.creation = confirmed.creation;
    else delete result.creation;
    return result;
  }
  return current.map((p) => {
    const before = sent.find((s) => s.id === p.id),
      confirmed = checkpoint.find((s) => s.id === p.id);
    return {
      ...merge(p, before, confirmed, projectPayload),
      visits: p.visits.map((v) =>
        merge(
          v,
          before?.visits.find((b) => b.id === v.id),
          confirmed?.visits.find((b) => b.id === v.id),
          visitPayload,
        ),
      ),
    };
  });
}
