"use client";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project } from "../lib/types";
import { integrationRequest } from "../lib/integration";
import {
  CatalogEditor,
  type EditableProduct,
} from "../components/CatalogEditor";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Icon } from "../components/Icon";
type Product = EditableProduct & {
  description: string;
  review_required?: boolean;
  images?: { url: string | null; ambiguous: boolean }[];
};
const defaults = {
  query: "",
  category: "",
  material: "",
  finish: "",
  review: "",
  sort: "name",
};
export function CatalogPage({
  client,
  userId,
}: {
  client: SupabaseClient;
  projects: Project[];
  userId: string;
}) {
  const [editing, setEditing] = useState<Product | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mode, setMode] = useState<"browse" | "manage">("browse");
  const [filters, setFilters] = useState(defaults);
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<Product[]>([]);
  const [facets, setFacets] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<number | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        sessionStorage.getItem("miranda-catalog-filters") ?? "null",
      );
      if (saved)
        setFilters({
          ...defaults,
          ...Object.fromEntries(
            Object.keys(defaults)
              .filter((k) => typeof saved[k] === "string")
              .map((k) => [k, saved[k]]),
          ),
        });
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(
        "miranda-catalog-filters",
        JSON.stringify(filters),
      );
    } catch {}
    const timer = setTimeout(() => void search(0), 200);
    return () => clearTimeout(timer);
  }, [ready, filters]);
  async function search(offset = 0) {
    const seq = ++sequence.current;
    setBusy(true);
    setFailed(false);
    try {
      const params = new URLSearchParams({
        ...filters,
        q: filters.query,
        offset: String(offset),
      });
      params.delete("query");
      const result = await integrationRequest<{
        items: Product[];
        next_offset: number | null;
        total?: number;
        facets?: Record<string, string[]>;
      }>(client, `catalog/products?${params}`);
      if (seq !== sequence.current) return;
      setItems((old) => (offset ? [...old, ...result.items] : result.items));
      setNext(result.next_offset);
      setTotal(result.total ?? null);
      setFacets(result.facets ?? {});
      setMessage(
        result.items.length
          ? ""
          : "No encontramos referencias con estos filtros.",
      );
    } catch (e) {
      if (seq === sequence.current) {
        setFailed(true);
        setMessage(
          e instanceof Error ? e.message : "No se pudo cargar el catálogo.",
        );
      }
    } finally {
      if (seq === sequence.current) setBusy(false);
    }
  }
  const patch = (key: keyof typeof defaults, value: string) =>
    setFilters((f) => ({ ...f, [key]: value }));
  return (
    <section className="p-5 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Catálogo de materiales</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Explora materiales y acabados. Para añadirlos a un ambiente, abre su
            proyecto y configura la selección.
          </p>
        </div>
        <div
          role="group"
          aria-label="Modo del catálogo"
          className="flex rounded-lg border border-slate-300 bg-white p-1"
        >
          <button
            aria-pressed={mode === "browse"}
            onClick={() => setMode("browse")}
            className={`rounded-md px-4 text-sm ${mode === "browse" ? "bg-slate-900 text-white" : "text-slate-700"}`}
          >
            Explorar
          </button>
          <button
            aria-pressed={mode === "manage"}
            onClick={() => setMode("manage")}
            className={`rounded-md px-4 text-sm ${mode === "manage" ? "bg-slate-900 text-white" : "text-slate-700"}`}
          >
            Revisar y editar
          </button>
        </div>
      </div>
      <p className="mt-6 rounded-lg bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
        {mode === "manage"
          ? "Edición privada de tu usuario: las fichas y tarifas se guardan en el servidor local de desarrollo. No se publican ni se comparten con otras cuentas."
          : "Catálogo en revisión. Las referencias todavía no están aprobadas para renders o cotizaciones."}
      </p>
      <form
        className="surface mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 text-sm font-semibold">
            Buscar referencia
            <input
              maxLength={120}
              value={filters.query}
              onChange={(e) => patch("query", e.target.value)}
              placeholder="Nombre, código o acabado"
              className="mt-2 block w-full rounded-lg border border-slate-300 p-3 font-normal"
            />
          </label>
          <Button disabled={busy} type="submit">
            <Icon name="search" size={18} />
            {busy ? "Buscando…" : "Buscar"}
          </Button>
        </div>
        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="catalog-filters"
          onClick={() => setFiltersOpen((v) => !v)}
          className="mt-3 w-full rounded-lg border border-slate-300 px-3 text-left text-sm sm:hidden"
        >
          {filtersOpen ? "Ocultar filtros" : "Filtrar y ordenar"}
          {[
            filters.category,
            filters.material,
            filters.finish,
            filters.review,
          ].filter(Boolean).length
            ? ` · ${[filters.category, filters.material, filters.finish, filters.review].filter(Boolean).length} activos`
            : ""}
        </button>
        <div
          id="catalog-filters"
          className={`${filtersOpen ? "grid" : "hidden"} mt-4 gap-3 sm:grid sm:grid-cols-2 xl:grid-cols-5`}
        >
          {(["category", "material", "finish"] as const).map((key, i) => (
            <label key={key} className="text-sm">
              {["Categoría", "Material", "Acabado"][i]}
              <select
                aria-label={["Categoría", "Material", "Acabado"][i]}
                value={filters[key]}
                onChange={(e) => patch(key, e.target.value)}
                className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-2"
              >
                <option value="">Todos</option>
                {facets[key]?.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
          <label className="text-sm">
            Revisión de imágenes
            <select
              value={filters.review}
              onChange={(e) => patch("review", e.target.value)}
              className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-2"
            >
              <option value="">Todas</option>
              <option value="issues">Con incidencias</option>
              <option value="clear">Sin incidencias detectadas</option>
            </select>
          </label>
          <label className="text-sm">
            Ordenar
            <select
              value={filters.sort}
              onChange={(e) => patch("sort", e.target.value)}
              className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-2"
            >
              <option value="name">Nombre</option>
              <option value="sku">Código</option>
              <option value="">Orden de importación</option>
            </select>
          </label>
        </div>
      </form>
      <div className="my-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p role="status">
          {busy
            ? "Cargando referencias…"
            : total !== null
              ? `${total} resultados · ${items.length} visibles`
              : `${items.length} referencias visibles`}
        </p>
        <button
          className="px-2 underline underline-offset-4"
          onClick={() => setFilters(defaults)}
        >
          Limpiar filtros
        </button>
      </div>
      {message && (
        <div role={failed ? "alert" : "status"} className="status-note mb-5">
          {message}
          {failed && (
            <Button className="ml-3" onClick={() => void search()}>
              Reintentar
            </Button>
          )}
        </div>
      )}
      <div className="catalog-grid" aria-busy={busy}>
        {items.map((p) => (
          <article
            key={p.id}
            className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white"
          >
            <button
              aria-label={`Ver imágenes de ${p.name}`}
              onClick={() => setDetail(p)}
              className="relative grid aspect-[4/3] w-full place-items-center border-b border-slate-100 bg-[#fafaf8] p-5"
            >
              {p.images?.[0]?.url ? (
                <img
                  src={p.images[0].url}
                  alt={p.name}
                  loading="lazy"
                  width={400}
                  height={300}
                  onError={(e) => {
                    e.currentTarget.hidden = true;
                    e.currentTarget.nextElementSibling?.removeAttribute(
                      "hidden",
                    );
                  }}
                  className="h-full max-h-48 w-full object-contain"
                />
              ) : null}
              <span
                hidden={!!p.images?.[0]?.url}
                className="text-sm text-slate-600"
              >
                Imagen no disponible
              </span>
              {(p.images?.length ?? 0) > 1 && (
                <span className="absolute bottom-3 right-3 rounded bg-white px-2 py-1 text-xs">
                  {p.images?.length} imágenes
                </span>
              )}
            </button>
            <div className="flex flex-1 flex-col p-5">
              <p className="text-xs text-slate-600">
                {p.sku} · {p.category}
              </p>
              <h2 className="mt-2 text-base font-bold leading-6">{p.name}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {p.description}
              </p>
              {p.review_required && (
                <p className="mt-3 text-xs font-semibold text-amber-900">
                  Revisar asociación o duplicado de imagen
                </p>
              )}
              <p className="mb-4 mt-3 text-sm text-slate-600">
                {p.prices?.length
                  ? `${p.prices.length} tarifas en borrador`
                  : "Precio base por configurar"}
              </p>
              <Button
                className="mt-auto w-full"
                onClick={() =>
                  mode === "manage" ? setEditing(p) : setDetail(p)
                }
              >
                {mode === "manage"
                  ? "Editar ficha y precios"
                  : "Ver ficha e imágenes"}
              </Button>
            </div>
          </article>
        ))}
      </div>
      {next !== null && (
        <div className="mt-6 text-center">
          <Button disabled={busy} onClick={() => void search(next)}>
            Cargar más referencias
          </Button>
        </div>
      )}
      {detail && (
        <Dialog
          wide
          titleId="product-detail-title"
          onClose={() => setDetail(null)}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm text-slate-600">
                {detail.sku} · {detail.category}
              </p>
              <h2 id="product-detail-title" className="mt-1 text-2xl font-bold">
                {detail.name}
              </h2>
            </div>
            <Button onClick={() => setDetail(null)}>Cerrar</Button>
          </div>
          <p className="my-4 text-sm leading-6 text-slate-600">
            {detail.description}
          </p>
          <div className="grid gap-5">
            {detail.images?.map((im, i) => (
              <figure key={i} className="rounded-lg bg-slate-50 p-4">
                {im.url ? (
                  <img
                    src={im.url}
                    alt={`${detail.name} · imagen ${i + 1}`}
                    className="max-h-[55dvh] w-full object-contain"
                  />
                ) : (
                  <p>
                    Imagen no disponible. Cierra y vuelve a buscar para renovar
                    el acceso.
                  </p>
                )}
                <figcaption className="mt-3 text-sm text-slate-600">
                  Imagen {i + 1}
                  {im.ambiguous ? " · Asociación pendiente de revisión" : ""}
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="mt-5 text-sm text-amber-900">
            Referencia pendiente de aprobación comercial. No representa una
            tarifa vigente.
          </p>
        </Dialog>
      )}
      {editing && (
        <CatalogEditor
          key={editing.id}
          product={editing}
          client={client}
          userId={userId}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setItems((old) =>
              old.map((p) =>
                p.id === saved.id
                  ? {
                      ...p,
                      ...saved,
                      description: [
                        saved.material,
                        saved.finish,
                        saved.dimensions,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    }
                  : p,
              ),
            );
            setEditing(null);
            setMessage(
              "Ficha y precios guardados en tu borrador del servidor local.",
            );
          }}
        />
      )}
    </section>
  );
}
