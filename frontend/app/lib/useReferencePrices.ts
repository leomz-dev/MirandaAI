"use client";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { errorText, integrationMessages, integrationRequest, outcomeText } from "./integration";
import { rebasePrices, samePrices, type Price } from "./price-form";

type ReferencePrices = { version: string; prices: Price[] };

/** Precios que usa hoy la cotización para una referencia y cómo cambiarlos. Son de todo el equipo. */
export function useReferencePrices(client: SupabaseClient, id: string, enabled: boolean) {
  const [current, setCurrent] = useState<ReferencePrices | null>(null);
  const [error, setError] = useState("");
  const [applying, setApplying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const load = () => integrationRequest<ReferencePrices>(client, `admin/catalog/prices?id=${encodeURIComponent(id)}`);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setError("");
    load().then(
      (value) => { if (active) setCurrent(value); },
      (e) => { if (active) setError(errorText(e, "No se pudieron consultar los precios de esta referencia.")); },
    );
    return () => { active = false; };
  }, [id, enabled, attempt]);

  /** Devuelve lo que quedó guardado, o null si no se pudo: el motivo queda en `error`. */
  async function apply(prices: Price[]): Promise<ReferencePrices | null> {
    if (!current || applying) return null;
    setApplying(true);
    setError("");
    try {
      const saved = await integrationRequest<ReferencePrices>(client, "admin/catalog/prices", {
        id, expected_version: current.version, prices,
      });
      setCurrent(saved);
      return saved;
    } catch (e) {
      // Pudo guardarse sin que llegara la respuesta, o pudo cambiarlos otra persona: se mira qué hay ahora.
      const latest = await load().catch(() => null);
      if (latest) {
        setCurrent(latest);
        if (samePrices(rebasePrices(prices, current.prices, latest.prices), latest.prices)) return latest;
      }
      setError(!latest ? outcomeText(e, "No hubo respuesta y no sabemos si los precios quedaron guardados. Vuelve a pulsar «Guardar».")
        : latest.version !== current.version ? integrationMessages.CATALOG_PRICES_CONFLICT
        : outcomeText(e, "Los precios no se guardaron. Vuelve a pulsar «Guardar»."));
      return null;
    } finally {
      setApplying(false);
    }
  }

  return { current, error, applying, apply, dismiss: () => setError(""), retry: () => setAttempt((v) => v + 1) };
}
