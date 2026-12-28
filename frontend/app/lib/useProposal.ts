"use client";
import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { roomTitles, type Project } from "./types";
import { integrationRequest } from "./integration";
import { isTile } from "../components/TilePhoto";
import { ceilingLabel, chosenFinishes, wallLabel } from "../../../backend/src/project-scope";
import { lineSurface } from "../../../backend/src/general-prices";
import { roomChoices, type RoomChoices } from "../../../backend/src/room-progress";
import type { QuotationSnapshot } from "../../../backend/src/quotations";

export type ProposalItem = {
  product_id: string;
  sku: string;
  name: string;
  target: string;
  quantity: string;
  image: string | null;
  /** La foto es una muestra de piso o enchape: se recorta igual que en el catálogo. */
  tile: boolean;
  detail: string;
  /** Piso, enchape o pintura: en Obra gris lo cubre el precio por metraje. */
  covered: boolean;
};
export type ProposalRoom = {
  id: string;
  name: string;
  space: string;
  photo: string | null;
  /** Render elegido para el cliente. Nulo si no hay o si los acabados cambiaron después. */
  render: string | null;
  /** El render parte de una vista del plano, no de una foto del espacio. */
  fromPlan: boolean;
  /** Se eligió un render, pero los acabados cambiaron después: ya no se muestra. */
  outdated: boolean;
  choices: RoomChoices;
  wall: string;
  ceiling: string;
  /** Estucado y cielo raso elegidos: no son productos y se cobran por m² o por metraje. */
  finishes: string[];
  items: ProposalItem[];
};

/** Acabados elegidos: productos, estucado de paredes y cielo raso. */
export const finishCount = (room?: ProposalRoom) => room ? room.items.length + room.finishes.length : 0;

type Selection = { product_id: string; sku: string; name: string; target: string; quantity: string };
type Configuration = {
  record: { snapshot: { selection?: Selection[]; finishes?: { wall?: string | null; ceiling?: string | null } } } | null;
  photo_url: string | null;
  render_url?: string;
  render_outdated?: boolean;
  render_from_plan?: boolean;
};
export type CatalogItem = { id: string; sku: string; category?: string; material?: string; finish?: string; dimensions?: string; review_required?: boolean; images?: { url: string | null; ambiguous?: boolean }[] };

const none: string[] = [];
// Las fotos firmadas del catálogo duran 10 minutos: se reutilizan menos tiempo y se piden de nuevo al reabrir.
const PHOTO_MS = 5 * 60 * 1000;
const products = new Map<string, { at: number; item: Promise<CatalogItem | null | undefined> }>();
/** Nulo si el catálogo no tiene la referencia; sin definir si no se pudo consultar. */
export function productFor(client: SupabaseClient, line: Pick<Selection, "product_id" | "sku">) {
  const key = line.product_id;
  if (Date.now() - (products.get(key)?.at ?? 0) > PHOTO_MS) {
    // También las eliminadas: el ambiente que ya la tenía la sigue mostrando.
    // Sin `source: "published"`: esa lista solo trae tarifas, sin fotos y sin buscar por código.
    products.set(key, { at: Date.now(), item: integrationRequest<{ items: CatalogItem[] }>(client,
      "catalog/products?" + new URLSearchParams({ q: line.sku, view: "room", archived: "include" }))
      .then(page => {
        // Hay códigos repetidos en el catálogo: por código solo vale si identifica un único producto.
        const same = page.items.filter(p => p.sku === line.sku);
        return page.items.find(p => p.id === line.product_id) ?? (same.length === 1 ? same[0] : null);
      })
      .catch(() => { products.delete(key); return undefined; }) });
  }
  return products.get(key)!.item;
}

/**
 * Acabados guardados de cada ambiente, con su foto de visita y la foto de catálogo de cada producto.
 * Se leen al abrir la cotización y otra vez con cada guardado (`saves`); mientras tanto quedan los anteriores.
 */
export function useProposalRooms(client: SupabaseClient, project: Project, visible: boolean, saves: number) {
  const [rooms, setRooms] = useState<ProposalRoom[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const saved = project.visits.filter(v => v.revision);
  /** Lectura a la que corresponden los `rooms`: mientras no sea la actual, son los de antes. */
  const [loaded, setLoaded] = useState("");
  const signature = saved.map(v => `${v.id}:${v.revision}:${v.name}:${v.space}`).join("|");
  const wanted = `${signature}~${attempt}~${saves}`;
  useEffect(() => {
    let active = true;
    if (!signature || !visible) return setLoaded("");
    const titles = roomTitles(project.visits);
    void (async () => {
      const results = await Promise.allSettled(saved.map(async visit => {
        const config = await integrationRequest<Configuration>(client, `rooms/${visit.id}/configuration`);
        const selection = config.record?.snapshot.selection ?? [];
        const items = await Promise.all(selection.map(async line => {
          const product = await productFor(client, line);
          // Una foto sin confirmar no se le muestra al cliente.
          const image = product?.images?.find(i => i.url && !i.ambiguous)?.url ?? null;
          const detail = [product?.material, product?.finish, product?.dimensions].filter(Boolean).join(" · ");
          return {
            product_id: line.product_id, sku: line.sku, name: line.name || line.sku,
            target: line.target, quantity: line.quantity,
            image, tile: isTile(product ?? {}), covered: !!lineSurface(product?.category, line),
            // La misma foto ilustra varios colores del catálogo.
            detail: image && product?.review_required ? `${detail}. La foto muestra el diseño, no el color` : detail,
          };
        }));
        return {
          id: visit.id, name: titles.get(visit.id)!, space: visit.space, photo: config.photo_url,
          render: config.render_url ?? null, fromPlan: !!config.render_from_plan, outdated: !!config.render_outdated, choices: roomChoices(config.record?.snapshot),
          wall: wallLabel(config.record?.snapshot.finishes?.wall),
          ceiling: ceilingLabel(config.record?.snapshot.finishes?.ceiling),
          finishes: chosenFinishes(config.record?.snapshot.finishes).map(f => f.key), items,
        } satisfies ProposalRoom;
      }));
      if (!active) return;
      setRooms(results.flatMap(r => r.status === "fulfilled" ? [r.value] : []));
      setFailed(saved.filter((_, i) => results[i].status === "rejected").map(v => v.id));
      setLoaded(wanted);
    })();
    return () => { active = false; };
    // La firma resume los ambientes guardados; `saved` cambia de identidad en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, signature, attempt, visible, saves]);
  const reload = useCallback(() => setAttempt(n => n + 1), []);
  return { rooms: signature ? rooms : [], fresh: !signature || loaded === wanted, signature, failed: signature ? failed : none, reload };
}

/**
 * Reparte las líneas de la cotización entre los ambientes para mostrar un subtotal por ambiente.
 * Los precios cerrados por metraje (`closed`) son de todo el apartamento y no se reparten.
 * Solo es presentación: el total sigue saliendo del cálculo del servidor.
 */
export function roomSubtotals(rooms: ProposalRoom[], snapshot: QuotationSnapshot) {
  const closed = snapshot.lines.filter(line => line.kind === "area");
  const pending = snapshot.lines.filter(line => line.kind !== "area").map(line => ({ line, used: false }));
  const totals = new Map<string, bigint>();
  for (const room of rooms) {
    let sum = BigInt(0);
    for (const p of pending) if (p.line.room_id === room.id) { p.used = true; sum += BigInt(p.line.line_total_minor); }
    // Las cotizaciones anteriores no guardaban el ambiente de cada línea.
    for (const item of room.items) {
      const match = pending.find(p => !p.used && !p.line.room_id && p.line.product_id === item.product_id &&
        p.line.target === item.target && p.line.quantity === item.quantity);
      if (match) { match.used = true; sum += BigInt(match.line.line_total_minor); }
    }
    totals.set(room.id, sum);
  }
  const other = pending.filter(p => !p.used).reduce((s, p) => s + BigInt(p.line.line_total_minor), BigInt(0));
  return { totals, other, closed };
}
