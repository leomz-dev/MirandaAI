"use client";
import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "./types";
import { integrationRequest } from "./integration";
import { ceilingLabel, chosenFinishes, wallLabel } from "../../../backend/src/project-scope";
import type { QuotationSnapshot } from "../components/QuotationDocument";

export type ProposalItem = {
  product_id: string;
  sku: string;
  name: string;
  target: string;
  quantity: string;
  image: string | null;
  detail: string;
};
export type ProposalRoom = {
  id: string;
  name: string;
  space: string;
  photo: string | null;
  wall: string;
  ceiling: string;
  /** Acabados elegidos que aún no tienen tarifa: la cotización no los suma. */
  unpriced: string[];
  items: ProposalItem[];
};

/** Acabados elegidos: productos y estucado de paredes. */
export const finishCount = (room?: ProposalRoom) => room ? room.items.length + (room.wall ? 1 : 0) : 0;

type Selection = { product_id: string; sku: string; name: string; target: string; quantity: string };
type Configuration = {
  record: { snapshot: { selection?: Selection[]; finishes?: { wall?: string | null; ceiling?: string | null } } } | null;
  photo_url: string | null;
};
type CatalogItem = { id: string; sku: string; material?: string; finish?: string; dimensions?: string; images?: { url: string | null }[] };

// Las fotos firmadas del catálogo duran 10 minutos: basta para una reunión y se piden de nuevo al reabrir.
const products = new Map<string, Promise<CatalogItem | null>>();
function productFor(client: SupabaseClient, line: Selection) {
  const key = line.product_id;
  if (!products.has(key)) {
    products.set(key, integrationRequest<{ items: CatalogItem[] }>(client,
      "catalog/products?" + new URLSearchParams({ source: "published", q: line.sku }))
      .then(page => page.items.find(p => p.id === line.product_id) ?? page.items.find(p => p.sku === line.sku) ?? null)
      .catch(() => { products.delete(key); return null; }));
  }
  return products.get(key)!;
}

/** Acabados guardados de cada ambiente, con su foto de visita y la foto de catálogo de cada producto. */
export function useProposalRooms(client: SupabaseClient, project: Project) {
  const [rooms, setRooms] = useState<ProposalRoom[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const saved = project.visits.filter(v => v.revision);
  const signature = saved.map(v => `${v.id}:${v.revision}:${v.name}:${v.space}`).join("|");
  useEffect(() => {
    let active = true;
    if (!signature) return;
    void (async () => {
      const results = await Promise.allSettled(saved.map(async visit => {
        const config = await integrationRequest<Configuration>(client, `rooms/${visit.id}/configuration`);
        const selection = config.record?.snapshot.selection ?? [];
        const items = await Promise.all(selection.map(async line => {
          const product = await productFor(client, line);
          return {
            product_id: line.product_id, sku: line.sku, name: line.name || line.sku,
            target: line.target, quantity: line.quantity,
            image: product?.images?.find(i => i.url)?.url ?? null,
            detail: [product?.material, product?.finish, product?.dimensions].filter(Boolean).join(", "),
          };
        }));
        return {
          id: visit.id, name: visit.name, space: visit.space, photo: config.photo_url,
          wall: wallLabel(config.record?.snapshot.finishes?.wall),
          ceiling: ceilingLabel(config.record?.snapshot.finishes?.ceiling),
          unpriced: chosenFinishes(config.record?.snapshot.finishes).map(f => f.key === "wall" ? "el estucado de paredes" : "el cielo raso"), items,
        } satisfies ProposalRoom;
      }));
      if (!active) return;
      setRooms(results.flatMap(r => r.status === "fulfilled" ? [r.value] : []));
      setFailed(results.some(r => r.status === "rejected"));
    })();
    return () => { active = false; };
    // La firma resume los ambientes guardados; `saved` cambia de identidad en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, signature, attempt]);
  const reload = useCallback(() => setAttempt(n => n + 1), []);
  return { rooms: signature ? rooms : [], failed: !!signature && failed, reload };
}

/**
 * Reparte las líneas de la cotización entre los ambientes para mostrar un subtotal por ambiente.
 * Solo es presentación: el total sigue saliendo del cálculo del servidor.
 */
export function roomSubtotals(rooms: ProposalRoom[], snapshot: QuotationSnapshot) {
  const pending = snapshot.lines.map(line => ({ line, used: false }));
  const totals = new Map<string, bigint>();
  for (const room of rooms) {
    let sum = BigInt(0);
    for (const item of room.items) {
      const match = pending.find(p => !p.used && p.line.product_id === item.product_id &&
        p.line.target === item.target && p.line.quantity === item.quantity);
      if (match) { match.used = true; sum += BigInt(match.line.line_total_minor); }
    }
    totals.set(room.id, sum);
  }
  const other = pending.filter(p => !p.used).reduce((s, p) => s + BigInt(p.line.line_total_minor), BigInt(0));
  return { totals, other };
}
