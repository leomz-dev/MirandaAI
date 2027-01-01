"use client";
import { categoryOptions } from "../../../backend/src/catalog-taxonomy";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { errorText, integrationRequest, outcomeText } from "../lib/integration";
import {
  CatalogEditor,
  type EditableProduct,
} from "../components/CatalogEditor";
import { ReferenceEditor } from "../components/ReferenceEditor";
import { BaseFinishPrices } from "../components/BaseFinishPrices";
import { BuilderUnits } from "../components/BuilderUnits";
import { SearchField } from "../components/FormUI";
import { Icon } from "../components/Icon";
import { Button } from "../components/Button";
import { ProductCard } from "../components/ProductCard";
import { RateList } from "../components/RateList";
import { ratesOf, toRates, type Rate } from "../lib/rates";
import type { CatalogReference } from "../lib/catalog-reference";
import { Dialog } from "../components/Dialog";
type Product = EditableProduct & {
  description: string;
  /** Creada en la aplicación: su ficha es de todo el equipo. */
  created?: boolean;
  review_required?: boolean;
  rates?: Rate[];
  images?: { url: string | null; ambiguous: boolean }[];
};
type PublicationCandidate = {
  product_id: string;
  sku: string;
  name: string;
  unit: "unit" | "m2" | "ml";
  owner_id: string;
  revision: number;
  approved_image_count: number;
  draft: { name: string; category: string; prices: { city: string; unit: string; amount_cop: string }[] };
};
/** Una referencia recién guardada, como la entrega el catálogo. */
function productOf({ id, details, prices, images, archived }: CatalogReference): Product {
  const { spaces: _, ...card } = details;
  const rates = toRates(prices);
  return {
    ...card, id, created: true, images: images.map((image) => ({ ...image, ambiguous: false })),
    description: [card.material, card.finish, card.dimensions].filter(Boolean).join(" · "),
    ...(rates.length ? { rates, unit: rates[0].unit } : {}), ...(archived ? { archived } : {}),
  } as Product;
}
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
  isAdmin,
}: {
  client: SupabaseClient;
  isAdmin: boolean;
  userId: string;
}) {
  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [pricing, setPricing] = useState(false);
  /** Proyectos de constructora: ocupan la pantalla en lugar del catálogo. */
  const [builderUnits, setBuilderUnits] = useState(false);
  /** Lista de eliminadas, desde donde se recuperan. */
  const [archived, setArchived] = useState(false);
  /** Hasta cuándo pedir el catálogo sin la copia en memoria del servidor: acaba de cambiar. */
  const freshUntil = useRef(0);
  const [detail, setDetail] = useState<Product | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mode, setMode] = useState<"browse" | "manage">("browse");
  const [catalogMode, setCatalogMode] = useState<"published" | "staging_review">(
    "staging_review",
  );
  const [filters, setFilters] = useState(defaults);
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<Product[]>([]);
  const [facets, setFacets] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<PublicationCandidate[]>([]);
  const [candidatesNext, setCandidatesNext] = useState<number | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        sessionStorage.getItem("miranda-catalog-filters:" + userId) ?? "null",
      );
      if (saved)
        setFilters({
          ...defaults,
          ...Object.fromEntries(
            Object.keys(defaults)
              .filter((k) => typeof saved[k] === "string")
              .map((k) => [k, saved[k]]),
          ),
          category: typeof saved.category === "string" ? (categoryOptions([saved.category])[0] ?? "") : "",
        });
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(
        "miranda-catalog-filters:" + userId,
        JSON.stringify(filters),
      );
    } catch {}
    const timer = setTimeout(() => void search(0), 200);
    return () => clearTimeout(timer);
  }, [ready, filters, archived]);
  useEffect(() => {
    if (mode === "manage" && isAdmin) void loadCandidates(0);
  }, [mode, isAdmin]);
  async function loadCandidates(offset: number) {
    try {
      const result = await integrationRequest<{ items: PublicationCandidate[]; next_offset: number | null }>(
        client, `admin/catalog/candidates?offset=${offset}`,
      );
      setCandidates(old => offset ? [...old, ...result.items] : result.items);
      setCandidatesNext(result.next_offset);
    } catch (e) {
      setMessage(errorText(e, "No se pudieron cargar los productos por publicar."));
    }
  }
  async function publish(candidate: PublicationCandidate) {
    setBusy(true);
    try {
      await integrationRequest(client, "admin/catalog/publish", {
        owner_id: candidate.owner_id,
        product_id: candidate.product_id,
        expected_revision: candidate.revision,
      });
      setMessage(`${candidate.sku} publicado con sus tarifas.`);
      await loadCandidates(0);
      await search(0);
    } catch (e) {
      setMessage(outcomeText(e, "No se pudo confirmar la publicación. Actualiza la lista antes de volver a intentarlo."));
    } finally { setBusy(false); }
  }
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
      if (archived) params.set("archived", "only");
      if (Date.now() < freshUntil.current) params.set("fresh", "1");
      const result = await integrationRequest<{
        mode?: "published" | "staging_review";
        items: Product[];
        next_offset: number | null;
        total?: number;
        facets?: Record<string, string[]>;
      }>(client, `catalog/products?${params}`);
      if (seq !== sequence.current) return;
      if (result.mode) setCatalogMode(result.mode);
      setItems((old) => (offset ? [...old, ...result.items] : result.items));
      setNext(result.next_offset);
      setTotal(result.total ?? null);
      setFacets(result.facets ?? {});
      setMessage(
        result.items.length
          ? ""
          : archived && !Object.entries(filters).some(([key, value]) => key !== "sort" && value)
            ? "No hay referencias eliminadas."
            : "No encontramos referencias con estos filtros.",
      );
    } catch (e) {
      if (seq === sequence.current) {
        setFailed(true);
        setMessage(errorText(e, "No se pudo cargar el catálogo."));
      }
    } finally {
      if (seq === sequence.current) setBusy(false);
    }
  }
  const changed = () => { freshUntil.current = Date.now() + 40000; };
  const named = (product: { sku: string; name: string }) => `${product.name.trim()} (${product.sku.trim()})`;
  function remove(product: Product) {
    setItems((old) => old.filter((p) => p.id !== product.id));
    setTotal((n) => (n === null ? n : Math.max(0, n - 1)));
  }
  function onReference(reference: CatalogReference) {
    changed();
    const product = productOf(reference);
    const known = items.some((p) => p.id === product.id);
    setItems((old) => known ? old.map((p) => (p.id === product.id ? product : p)) : [product, ...old]);
    if (!known) setTotal((n) => (n === null ? n : n + 1));
    setFacets((old) => {
      const add = (key: string, value?: string) => [...new Set([...(old[key] ?? []), ...(value ? [value] : [])])].sort((a, b) => a.localeCompare(b, "es"));
      return { ...old, category: categoryOptions(add("category", product.category)), material: add("material", product.material), finish: add("finish", product.finish) };
    });
    setFailed(false);
    setMessage(`${named(product)} ${editing ? "se guardó" : "ya está en el catálogo"} para todo el equipo.${
      reference.prices.length ? "" : " Le falta un precio para poder cotizarla."}`);
    setEditing(null);
    setCreating(false);
  }
  function onDeleted(product: Product) {
    changed();
    remove(product);
    setEditing(null);
    setFailed(false);
    setMessage(`${named(product)} ya no aparece en el catálogo. Puedes recuperarla en «Eliminadas».`);
  }
  async function restore(product: Product) {
    setBusy(true);
    try {
      await integrationRequest(client, "admin/catalog/references/archive", { id: product.id, archived: false });
      changed();
      remove(product);
      setFailed(false);
      setMessage(`${named(product)} volvió al catálogo.`);
    } catch (e) {
      setMessage(outcomeText(e, "No se pudo confirmar. Vuelve a pulsar «Recuperar»."));
    } finally { setBusy(false); }
  }
  function show(next: boolean) {
    setItems([]);
    setTotal(null);
    setMessage("");
    setArchived(next);
  }
  const managing = isAdmin && mode === "manage" && catalogMode === "staging_review";
  const patch = (key: keyof typeof defaults, value: string) =>
    setFilters((f) => ({ ...f, [key]: value }));
  const detailRates = detail ? ratesOf(detail) : [];
  if (isAdmin && mode === "manage" && builderUnits) return (
    <div className="p-5 lg:p-8"><BuilderUnits client={client} onClose={() => setBuilderUnits(false)} /></div>
  );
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
        {isAdmin && <div
          role="group"
          aria-label="Modo del catálogo"
          className="flex rounded-lg border border-slate-300 bg-white p-1"
        >
          <button
            aria-pressed={mode === "browse"}
            onClick={() => { setMode("browse"); if (archived) show(false); }}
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
        </div>}
      </div>
      <p className="mt-6 rounded-lg bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
        {mode === "manage"
          ? archived
            ? "Estas referencias ya no se ofrecen. Los ambientes que las tenían las conservan y se cotizan igual."
            : catalogMode === "published"
            ? "Lo que edites se guarda solo y es privado: no cambia el catálogo ni las cotizaciones hasta publicarse."
            : "Aquí se ponen los precios a todo costo y sus vigencias. Al guardar una referencia, las cotizaciones de todo el equipo usan esos precios."
          : catalogMode === "published"
            ? "Catálogo oficial publicado. Los precios vigentes dependen de la ciudad y la fecha prevista de ejecución del proyecto."
            : "Catálogo en revisión. El precio de cada referencia depende de la ciudad y la fecha de ejecución. Los precios de prueba no tienen validez comercial."}
      </p>
      {isAdmin && mode === "manage" && <div className="mt-4 flex flex-wrap items-center gap-2">
        {archived ? <>
          <h2 className="mr-auto text-xl font-bold">Referencias eliminadas</h2>
          <Button onClick={() => show(false)}>Volver al catálogo</Button>
        </> : <>
          {managing && <Button variant="primary" onClick={() => { if (!failed) setMessage(""); setCreating(true); }}>
            <Icon name="plus" size={18} /> Nueva referencia
          </Button>}
          <Button onClick={() => setPricing(true)}>Precios de acabados base</Button>
          <Button onClick={() => setBuilderUnits(true)}>Proyectos de obra gris</Button>
          {managing && <Button onClick={() => show(true)}>Ver eliminadas</Button>}
        </>}
      </div>}
      {mode === "manage" && isAdmin && (catalogMode === "published" || candidates.length > 0) && (
        <section className="surface mt-5 p-5" aria-label="Publicación administrativa">
          <h2 className="text-lg font-semibold">Pendientes de publicación</h2>
          <p className="mt-1 text-sm text-slate-600">Solo se publican productos con foto aprobada y tarifas verificadas.</p>
          {candidates.length === 0 && <p className="mt-3 text-sm">No hay productos pendientes.</p>}
          <ul className="mt-3 space-y-3">
            {candidates.map(candidate => (
              <li key={`${candidate.owner_id}:${candidate.product_id}`} className="rounded-lg border p-3 text-sm">
                <p className="font-semibold">{candidate.sku} · {candidate.draft.name}</p>
                <p className="text-slate-600">{candidate.draft.category} · {candidate.unit} · {candidate.draft.prices?.length ?? 0} tarifas · {candidate.approved_image_count} imágenes aprobadas</p>
                <p className="text-xs text-slate-500">Versión {candidate.revision}</p>
                <Button className="mt-2" disabled={busy || candidate.approved_image_count < 1 || !candidate.draft.prices?.length}
                  onClick={() => void publish(candidate)}>Publicar producto y tarifas</Button>
              </li>
            ))}
          </ul>
          {candidatesNext !== null && <Button className="mt-3" disabled={busy} onClick={() => void loadCandidates(candidatesNext)}>Cargar más pendientes</Button>}
        </section>
      )}
      <form
        className="catalog-filters mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <div className="catalog-search">
          <SearchField label="Buscar referencia" maxLength={120} value={filters.query}
            onChange={e => patch("query", e.target.value)} placeholder="Nombre, código o acabado" />
          <Button className="form-search-action" disabled={busy} type="submit">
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
            <label key={key} className="form-field">
              {["Categoría", "Material", "Acabado"][i]}
              <select
                aria-label={["Categoría", "Material", "Acabado"][i]}
                value={filters[key]}
                onChange={(e) => patch(key, e.target.value)}
              >
                <option value="">Todos</option>
                {facets[key]?.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
          <label className="form-field">
            Revisión de imágenes
            <select
              value={filters.review}
              onChange={(e) => patch("review", e.target.value)}
            >
              <option value="">Todas</option>
              <option value="issues">Con incidencias</option>
              <option value="clear">Sin incidencias detectadas</option>
            </select>
          </label>
          <label className="form-field">
            Ordenar
            <select
              value={filters.sort}
              onChange={(e) => patch("sort", e.target.value)}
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
              ? `${total} ${total === 1 ? "resultado" : `resultados · ${items.length} visibles`}`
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
          <ProductCard
            key={p.id}
            product={p}
            catalogMode={catalogMode}
            onPreview={() => setDetail(p)}
            disabled={archived && busy}
            action={archived ? "Recuperar" : isAdmin && mode === "manage" ? "Editar ficha y precios" : "Ver ficha e imágenes"}
            onAction={() => {
              if (archived) return void restore(p);
              if (!isAdmin || mode !== "manage") return setDetail(p);
              // El aviso de la referencia anterior no habla de esta.
              if (!failed) setMessage("");
              setEditing(p);
            }}
          />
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
          {detailRates.length > 0 && <section className="mt-5" aria-labelledby="product-detail-rates">
            <h3 id="product-detail-rates" className="font-bold">Precios a todo costo</h3>
            <RateList rates={detailRates} />
          </section>}
          <p
            className={`mt-5 text-sm ${catalogMode === "published" ? "text-slate-600" : "text-amber-900"}`}
          >
            {catalogMode === "published"
              ? "Referencia oficial publicada. El valor unitario exacto se resuelve según ciudad y fecha de ejecución."
              : detailRates.some(rate => rate.test)
                ? "Precios de prueba, sin validez comercial."
                : detailRates.length ? "Referencia en revisión con tarifa cargada." : "Referencia sin tarifa cargada."}
          </p>
        </Dialog>
      )}
      {isAdmin && pricing && <BaseFinishPrices client={client} onClose={() => setPricing(false)} />}
      {isAdmin && (creating || editing?.created) && (
        <ReferenceEditor
          key={editing?.id ?? "new"}
          id={editing?.id}
          client={client}
          onClose={() => { setCreating(false); setEditing(null); }}
          onSaved={onReference}
          onDeleted={() => editing && onDeleted(editing)}
        />
      )}
      {isAdmin && editing && !editing.created && (
        <CatalogEditor
          key={editing.id}
          product={editing}
          client={client}
          userId={userId}
          onClose={(note, changes) => {
            if (changes) setItems((old) => old.map((p) => p.id === editing.id ? { ...p, ...changes } : p));
            setEditing(null);
            if (note) setMessage(note);
          }}
          onDeleted={() => onDeleted(editing)}
          onPrices={(rates) => setItems((old) => old.map((p) =>
            p.id === editing.id ? { ...p, rates, unit: rates[0]?.unit, prices: [], prices_base: [] } : p))}
          onSaved={(saved, note) => {
            setItems((old) =>
              old.map((p) =>
                p.id === saved.id
                  ? {
                      ...p,
                      ...saved,
                      rates: p.rates,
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
            setMessage(note);
          }}
        />
      )}
    </section>
  );
}
