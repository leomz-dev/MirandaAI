"use client";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { errorText, integrationRequest } from "./integration";

// Each panel can retry independently. Cancel its request on navigation or refresh.
export function useRemoteData<T>(client: SupabaseClient, path: string, timeout: number) {
  const [data, setData] = useState<T | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const request = new AbortController();
    void integrationRequest<T>(client, path, undefined,
      AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]))
      .then(value => { if (!request.signal.aborted) setData(value); })
      .catch(e => {
        if (request.signal.aborted) return;
        setError(errorText(e, "No se pudo completar la consulta."));
      })
      .finally(() => { if (!request.signal.aborted) setBusy(false); });
    return () => request.abort();
  }, [client, path, timeout, attempt]);

  function refresh() {
    setBusy(true);
    setError("");
    setAttempt(n => n + 1);
  }

  return { data, busy, error, refresh, attempt };
}
