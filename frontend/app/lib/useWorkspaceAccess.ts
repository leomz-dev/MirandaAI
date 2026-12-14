"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { workspaceAccess, type WorkspaceRole } from "../../../backend/src/access";

// Workspace is keyed by user ID. Never reuse a previous account's permissions.
export function useWorkspaceAccess(client: SupabaseClient) {
  const [role, setRole] = useState<WorkspaceRole | null | undefined>(undefined);
  const [revoked, setRevoked] = useState(false);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const { data, error } = await client.rpc("current_user_role").abortSignal(AbortSignal.timeout(10000));
      if (request === sequence.current) {
        // A failed network check is different from an explicitly removed membership.
        if (!error) setRevoked(data === null);
        setRole(error ? null : workspaceAccess(data).role);
      }
    } catch {
      if (request === sequence.current) setRole(null);
    }
  }, [client]);
  useEffect(() => {
    void refresh();
    const recheck = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(recheck, 60000);
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", recheck);
    return () => {
      ++sequence.current;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("focus", recheck);
    };
  }, [refresh]);
  return { ...workspaceAccess(role), checking: role === undefined, revoked, refresh };
}
export type WorkspaceAccess = ReturnType<typeof useWorkspaceAccess>;
