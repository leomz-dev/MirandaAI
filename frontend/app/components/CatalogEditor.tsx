"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CloudIcon } from "@phosphor-icons/react/dist/csr/Cloud";
import { FloppyDiskIcon } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { Button } from "./Button";
import { FormHeading } from "./FormUI";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { ProductPhoto, type ProductCardData } from "./ProductCard";
import { RateList } from "./RateList";
import { formatCOP, parseCOP, priceIssues, rebasePrices, samePrices, shiftDate, type Price } from "../lib/price-form";
import { toRates, type Rate } from "../lib/rates";
import { cities } from "../lib/types";
import { useCloudDraft } from "../lib/useCloudDraft";
import { useReferencePrices } from "../lib/useReferencePrices";
import styles from "./CatalogEditor.module.css";

export type EditableProduct = {
  id: string;
  sku: string;
  name: string;
  category: string;
  material?: string;
  finish?: string;
  dimensions?: string;
  revision?: number;
  prices?: Price[];
  /** Tarifas desde las que se empezó a editar `prices`. */
  prices_base?: Price[];
};

const fields = [
  ["name", "Nombre", "Nombre comercial"],
  ["category", "Categoría", "Ej. Piso"],
  ["material", "Material", "Ej. Porcelanato"],
  ["finish", "Acabado / color", "Ej. Beige mate"],
  ["dimensions", "Medidas", "Ej. 60 × 60 cm"],
] as const;

const APPLIED = "Precios guardados: las cotizaciones ya los usan.";
const UNAPPLIED = "Cerraste sin aplicar los precios que cambiaste. Siguen en tu borrador: abre la ficha y guárdalos cuando quieras que se usen.";

function validate(draft: { name: string; category: string; prices: Price[] }) {
  const issues: Record<string, string> = {};
  if (!draft.name.trim()) issues.name = "Escribe un nombre.";
  if (!draft.category.trim()) issues.category = "Escribe una categoría.";
  return { ...issues, ...priceIssues(draft.prices, cities) };
}

function ReferencePhoto({ product }: { product: ProductCardData }) {
  const [index, setIndex] = useState(0);
  const photos = product.images?.filter((image) => image.url) ?? [];
  const count = photos.length;
  return (
    <div className={styles.photo} data-empty={!count || undefined}>
      <ProductPhoto product={{ ...product, images: photos.slice(index, index + 1) }} />
      {count > 1 && (
        <div className={styles.gallery}>
          <button type="button" aria-label="Imagen anterior"
            onClick={() => setIndex((index + count - 1) % count)}>
            <CaretLeftIcon aria-hidden size={18} />
          </button>
          <span aria-live="polite" aria-atomic="true">{index + 1} de {count}</span>
          <button type="button" aria-label="Imagen siguiente"
            onClick={() => setIndex((index + 1) % count)}>
            <CaretRightIcon aria-hidden size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

export function CatalogEditor({
  product,
  client,
  onClose,
  onSaved,
  onPrices,
  userId,
}: {
  product: EditableProduct & Pick<ProductCardData, "images" | "rates">;
  client: SupabaseClient;
  /** Lleva los cambios de precio que quedan sin aplicar, si se alcanzaron a consultar. */
  onClose: (note?: string, changes?: Pick<EditableProduct, "prices" | "prices_base">) => void;
  onSaved: (value: EditableProduct, note: string) => void;
  /** La cotización ya usa estas tarifas. */
  onPrices: (rates: Rate[]) => void;
  userId: string;
}) {
  // Una referencia en revisión tiene precios de todo el equipo: el borrador solo guarda cambios sin aplicar.
  const isReference = product.id.includes(":");
  const cloud = useCloudDraft(
    client,
    "catalog_product",
    product.id,
    `miranda-catalog-edit:${userId}:${product.id}`,
    {
      revision: product.revision ?? 0,
      name: product.name,
      category: product.category,
      material: product.material ?? "",
      finish: product.finish ?? "",
      dimensions: product.dimensions ?? "",
      prices: isReference ? [] : product.prices ?? [],
    } as Required<Pick<EditableProduct, "name" | "category" | "material" | "finish" | "dimensions" | "revision" | "prices">> & Pick<EditableProduct, "prices_base">,
    (value) => !Object.keys(validate(value)).length,
  );
  const draft = cloud.value;
  const team = useReferencePrices(client, product.id, isReference);
  const editable = (value: typeof draft): Price[] => !isReference ? value.prices
    : !team.current ? [] : rebasePrices(value.prices, value.prices_base ?? [], team.current.prices);
  const prices = editable(draft);
  const pending = !!team.current && !samePrices(prices, team.current.prices);
  const formRef = useRef<HTMLFormElement>(null);
  const focused = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [editingAmount, setEditingAmount] = useState<number | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const pricesTouched = useRef(false);
  const [applied, setApplied] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const refocus = useRef<HTMLElement | null>(null);
  const issues = validate({ ...draft, prices });
  const errors = Object.keys(issues);
  // Al volver a la ventana el borrador se consulta otra vez, sin quitarle la ficha de las manos a nadie.
  const loading = cloud.loading && !cloud.ready;
  const canSave = !loading && !team.applying && !cloud.conflicted && (pending || (cloud.dirty && !cloud.saving && !cloud.loading));
  const full = prices.length >= 30;

  useEffect(() => {
    if (!cloud.loading && !focused.current) {
      focused.current = true;
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    }
  }, [cloud.loading]);

  // Un cambio que las cotizaciones ya usan deja de ser un cambio: si siguiera en el borrador, más adelante pisaría el de otra persona.
  const settled = !!team.current && !pending && !cloud.loading && !cloud.conflicted && !!(draft.prices.length || draft.prices_base?.length);
  useEffect(() => { if (settled) discardPrices(); }, [settled]);

  // Sin nada pendiente, el aviso del último intento ya no viene al caso.
  const outdated = !!team.current && !pending && !!team.error;
  useEffect(() => { if (outdated) team.dismiss(); }, [outdated]);

  function close() {
    if (team.applying) return;
    if (pending && pricesTouched.current) {
      setLeaving(true);
      focus(cloud.conflicted ? "leave-anyway" : "leave");
    } else if (!cloud.saving) leave();
  }

  /** Cierra y cuenta lo que quedó de verdad. */
  function leave() {
    const note = pending && pricesTouched.current ? UNAPPLIED : applied ? APPLIED : undefined;
    if (cloud.loading || cloud.dirty || cloud.revision === (product.revision ?? 0))
      return onClose(note, isReference && cloud.ready ? { prices: draft.prices, prices_base: draft.prices_base } : undefined);
    const renamed = fields.some(([key]) => draft[key] !== (product[key] ?? ""));
    onSaved({ ...product, ...draft, revision: cloud.revision }, note
      ?? (!isReference ? "Ficha y precios guardados. Son privados hasta publicarse."
        : renamed ? "Ficha guardada. Sus cambios solo los ves tú." : ""));
  }

  useEffect(() => {
    if (!finishing || cloud.saving || team.applying) return;
    setFinishing(false);
    leave();
  }, [finishing, cloud.saving, team.applying]);

  // Un control deshabilitado mientras se guarda pierde el foco: se le devuelve, o pasa al aviso si algo falló.
  useEffect(() => {
    const node = refocus.current;
    if (!node || team.applying || (cloud.saving && !team.error)) return;
    refocus.current = null;
    if (team.error) return focus("price-error");
    // Fuera del efecto: así el campo del precio alcanza a seleccionar lo que tenía.
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body && !document.activeElement?.matches(":disabled")) return;
      (node.isConnected && !node.matches(":disabled") ? node : formRef.current?.querySelector<HTMLElement>("#catalog-close"))
        ?.focus({ preventScroll: true });
    });
  }, [team.applying, team.error, cloud.saving]);

  async function submit(thenClose = false) {
    if (!canSave) return;
    setSubmitted(true);
    setLeaving(false);
    if (errors.length) {
      focus(errors.length > 1 ? "errors" : errors[0]);
      return;
    }
    if (pending) {
      refocus.current = document.activeElement as HTMLElement | null;
      const saved = await team.apply(prices);
      if (!saved) return;
      pricesTouched.current = false;
      setApplied(true);
      onPrices(toRates(saved.prices));
      discardPrices();
    }
    await cloud.save();
    if (thenClose) setFinishing(true);
  }

  function focus(id: string, showRate = false) {
    requestAnimationFrame(() => {
      const node = formRef.current?.querySelector<HTMLElement>(`#catalog-${id}`);
      node?.focus({ preventScroll: true });
      const target = showRate ? node?.closest("fieldset") : node?.closest(".form-field") ?? node;
      target?.scrollIntoView({ block: "nearest" });
    });
  }

  function field(key: string, label: string, required = true, showIssue = false) {
    const id = `catalog-${key}`;
    const error = submitted || touched[key] || showIssue ? issues[key] : undefined;
    return {
      label: (
        <label htmlFor={id}>
          {label}{required && <span aria-hidden="true" className="form-required"> *</span>}
        </label>
      ),
      attrs: {
        id, required,
        "aria-invalid": !!error,
        "aria-describedby": error ? `${id}-error` : undefined,
        onBlur: () => setTouched((current) => ({ ...current, [key]: true })),
      },
      hint: error && <span className="form-error" id={`${id}-error`}>{error}</span>,
    };
  }

  function editPrices(change: (prices: Price[]) => Price[]) {
    pricesTouched.current = true;
    setLeaving(false);
    cloud.setValue((d) => ({
      ...d,
      prices: change(editable(d)),
      ...(team.current ? { prices_base: team.current.prices } : {}),
    }));
  }

  /** El borrador deja de tener precios propios y se ven los que usa la cotización. */
  function discardPrices() {
    cloud.setValue((d) => ({ ...d, prices: [], prices_base: [] }));
  }

  function patchPrice(index: number, patch: Partial<Price>) {
    editPrices((list) => list.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  }

  function addPrice() {
    const index = prices.length;
    setRemoving(null);
    setSubmitted(false);
    editPrices((list) => [...list, {
      city: "", unit: list[0]?.unit ?? "unit", amount_cop: "", valid_from: "", valid_until: "",
    }]);
    focus(`${index}-city`, true);
  }

  function removePrice(index: number) {
    editPrices((list) => list.filter((_, i) => i !== index));
    setRemoving(null);
    setTouched({});
    focus("add-price");
  }

  const status = loading ? "Buscando lo último que guardaste…"
    : team.applying ? "Guardando precios…"
    : cloud.saving && !pending ? "Guardando cambios…"
    : submitted && errors.length && !cloud.conflicted ? "Revisa los campos marcados para guardar."
    : cloud.dirty && errors.length && !cloud.conflicted ? "Completa los campos para que se guarde."
    : pending && team.error ? "Revisa el aviso antes de volver a guardar."
    : applied && !pending && cloud.failed && !cloud.conflicted ? "Las cotizaciones ya usan estos precios. Falta guardar la ficha: pulsa «Guardar»."
    : cloud.failed || cloud.conflicted ? cloud.message
    : pending ? "Estos precios todavía no se usan en las cotizaciones. Pulsa «Guardar»."
    : applied && !cloud.dirty ? APPLIED
    : cloud.message;

  return (
    <Dialog className="form-dialog form-dialog-catalog" titleId="edit-product-title" onClose={() => close()}>
      <form
        ref={formRef}
        className="form-editor"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormHeading
          id="edit-product-title"
          title="Editar ficha y precios"
          context={isReference ? "Catálogo" : <><span className={styles.catalog}>Catálogo</span><span className={styles.mobileDraft}>Solo lo ves tú</span></>}
          detail={product.sku}
          closeLabel="Cerrar editor"
          busy={(cloud.saving && !pending) || team.applying}
          onClose={() => close()}
        >
          {!isReference && <span className={styles.private}><LockSimpleIcon size={16} aria-hidden /> Solo lo ves tú</span>}
        </FormHeading>

        <div className="form-body">
          {submitted && errors.length > 1 && (
            <div id="catalog-errors" tabIndex={-1} className={styles.alert} role="alert">
              <strong>Revisa {errors.length} campos antes de guardar</strong>
              <ul>
                {errors.map((key) => (
                  <li key={key}>
                    <button type="button" onClick={() => focus(key)}>
                      {key.includes("-") && `Tarifa ${Number(key.split("-")[0]) + 1} · `}
                      {issues[key]}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <fieldset className={styles.details} disabled={loading || team.applying}>
            <legend className="sr-only">Datos del producto</legend>
            <ReferencePhoto product={product} />
            <div className={styles.fields}>
              {fields.map(([key, label, placeholder]) => {
                const input = field(key, label, key === "name" || key === "category");
                return (
                  <div className="form-field" key={key}>
                    {input.label}
                    <input {...input.attrs} maxLength={500} placeholder={placeholder} value={draft[key]}
                      onChange={(e) => cloud.setValue({ ...draft, [key]: e.target.value })} />
                    {input.hint}
                  </div>
                );
              })}
              {isReference && <p className={`form-help ${styles.note}`}>Los cambios de estos datos solo los ves tú. Los precios son para todo el equipo.</p>}
            </div>
          </fieldset>

          {team.error && (!team.current || pending) && (
            <div id="catalog-price-error" tabIndex={-1} role="alert" className={styles.alert}>
              <p>{team.error}</p>
              {!team.current && <Button type="button" className="mt-3" onClick={() => {
                team.retry();
                focus("prices");
              }}>Reintentar</Button>}
            </div>
          )}
          <fieldset className={styles.prices} disabled={loading || team.applying || (isReference && !team.current)} aria-labelledby="catalog-prices">
            <div className={styles.priceHeading}>
              <div>
                <h3 id="catalog-prices" tabIndex={-1}><TagIcon aria-hidden size={21} /> Precios a todo costo</h3>
                <p>{full ? "Llegaste al límite de 30 tarifas."
                  : isReference ? "Por ciudad y fecha de ejecución. Al guardar, las cotizaciones usan estos precios."
                  : "Define el precio por ciudad y fecha de ejecución."}</p>
              </div>
              <button id="catalog-add-price" type="button" onClick={addPrice} disabled={full}>
                <Icon name="plus" size={18} /> Añadir vigencia
              </button>
            </div>
            {isReference && !team.current && !team.error && <p role="status" className={styles.empty}>Consultando los precios…</p>}
            {!!team.current && !prices.length && <p className={styles.empty}>Sin precio, esta referencia no se puede cotizar. Añade una vigencia.</p>}
            {pending && !!team.current?.prices.length && <section className={styles.current} aria-labelledby="catalog-current-rates">
              <h4 id="catalog-current-rates">Precios que usan hoy las cotizaciones</h4>
              <RateList rates={toRates(team.current.prices)} />
              <button type="button" onClick={() => {
                pricesTouched.current = false;
                setRemoving(null);
                setLeaving(false);
                team.dismiss();
                discardPrices();
                focus("prices");
              }}>Descartar mis cambios y dejar estos</button>
            </section>}
            {prices.map((price, index) => {
              const city = field(`${index}-city`, "Ciudad", true, !!price.city && !cities.includes(price.city));
              const unit = field(`${index}-unit`, "Cobro por");
              const amount = field(`${index}-amount`, "Precio a todo costo (COP)");
              const from = field(`${index}-from`, "Desde");
              const until = field(`${index}-until`, "Hasta (incluido)");
              const number = index + 1;
              return (
                <fieldset key={index} id={`catalog-${index}-rate`} tabIndex={-1} className={styles.rate}>
                  <legend>Tarifa {number}</legend>
                  <div className={`form-field ${styles.city}`}>
                    {city.label}
                    <select {...city.attrs}
                      value={cities.includes(price.city) ? price.city : ""}
                      onChange={(e) => patchPrice(index, { city: e.target.value })}>
                      <option value="" disabled>Selecciona una ciudad</option>
                      {cities.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                    {city.hint}
                  </div>
                  <div className="form-field">
                    {unit.label}
                    <select {...unit.attrs} value={price.unit}
                      onChange={(e) => patchPrice(index, { unit: e.target.value as Price["unit"] })}>
                      <option value="unit">Unidad</option>
                      <option value="m2">Metro cuadrado (m²)</option>
                      <option value="ml">Metro lineal (ml)</option>
                    </select>
                    {unit.hint}
                  </div>
                  <div className="form-field">
                    {amount.label}
                    <div className={styles.money}>
                      <span aria-hidden="true">$</span>
                      <input {...amount.attrs} inputMode="numeric" maxLength={24} placeholder="85.000"
                        value={editingAmount === index ? price.amount_cop : formatCOP(price.amount_cop)}
                        onFocus={(e) => {
                          // Al quitar los puntos se pierde la selección y lo escrito se sumaría al precio anterior.
                          flushSync(() => setEditingAmount(index));
                          e.target.select();
                        }}
                        onBlur={() => { setEditingAmount(null); amount.attrs.onBlur(); }}
                        onChange={(e) => patchPrice(index, { amount_cop: parseCOP(e.target.value), test: undefined })} />
                    </div>
                    {amount.hint}
                  </div>
                  <div className="form-field">
                    {from.label}
                    <input {...from.attrs} type="date" value={price.valid_from}
                      onChange={(e) => patchPrice(index, { valid_from: e.target.value })} />
                    {from.hint}
                  </div>
                  <div className="form-field">
                    {until.label}
                    <input {...until.attrs} type="date" min={price.valid_from} value={shiftDate(price.valid_until, -1)}
                      onChange={(e) => patchPrice(index, { valid_until: shiftDate(e.target.value, 1) })} />
                    {until.hint}
                  </div>
                  <button type="button" className={styles.remove}
                    id={`catalog-remove-${index}`} aria-label={`Quitar tarifa ${number}`}
                    title="Quitar tarifa" aria-expanded={removing === index}
                    onClick={() => {
                      if (!price.city && !price.amount_cop && !price.valid_from && !price.valid_until)
                        return removePrice(index);
                      setRemoving(removing === index ? null : index);
                      if (removing !== index) focus("cancel-removal");
                    }}>
                    <TrashIcon size={20} aria-hidden />
                  </button>
                  {price.test && (
                    <p className={styles.test}>
                      Precio de prueba, sin validez comercial.
                      <button type="button" onClick={() => {
                        patchPrice(index, { test: undefined });
                        focus(`${index}-rate`);
                      }}>Es el precio real</button>
                    </p>
                  )}
                  {removing === index && (
                    <div className={styles.confirm} role="group" aria-label={`Quitar tarifa ${number}`}>
                      <span>¿Quitar la tarifa {number}?</span>
                      <Button id="catalog-cancel-removal" type="button" onClick={() => {
                        setRemoving(null);
                        focus(`remove-${index}`);
                      }}>Cancelar</Button>
                      <Button type="button" onClick={() => removePrice(index)}>Quitar</Button>
                    </div>
                  )}
                </fieldset>
              );
            })}
          </fieldset>

          {leaving && pending && (
            <div role="alert" className={styles.alert}>
              <strong>¿Cerrar sin aplicar los precios que cambiaste?</strong>
              <p>Quedan en tu borrador. Las cotizaciones los usan cuando los guardas.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button id="catalog-leave" type="button" variant="primary" disabled={!canSave || finishing} onClick={() => void submit(true)}>Guardar precios y cerrar</Button>
                <Button id="catalog-leave-anyway" type="button" disabled={team.applying || finishing} onClick={() => setFinishing(true)}>Cerrar sin aplicarlos</Button>
              </div>
            </div>
          )}
          {cloud.conflicted && (
            <div role="alert" className={styles.alert}>
              <strong>Hay dos versiones de esta ficha</strong>
              <p>Se cambió desde otro dispositivo. Elige con cuál seguir.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" onClick={() => void cloud.resolve(true)}>Dejar lo de esta pantalla</Button>
                <Button type="button" onClick={() => void cloud.resolve(false)}>Usar lo guardado</Button>
              </div>
            </div>
          )}
        </div>

        <footer className="form-footer">
          <p role="status" aria-atomic="true">
            {cloud.conflicted || (submitted && errors.length > 0) || (pending && team.error)
              ? <WarningCircleIcon aria-hidden size={20} />
              : <CloudIcon aria-hidden size={20} />}
            {status}
          </p>
          <div>
            <Button id="catalog-close" type="button" disabled={(cloud.saving && !pending) || team.applying} onClick={() => close()}>Cerrar</Button>
            <Button type="submit" variant="primary" disabled={!canSave}>
              <FloppyDiskIcon aria-hidden size={18} />
              {team.applying || (cloud.saving && !pending) ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
