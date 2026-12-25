"use client";

import { useEffect, useRef, useState } from "react";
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
import { formatCOP, parseCOP, priceIssues, shiftDate, type Price } from "../lib/price-form";
import { cities } from "../lib/types";
import { useCloudDraft } from "../lib/useCloudDraft";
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
};

const fields = [
  ["name", "Nombre", "Nombre comercial"],
  ["category", "Categoría", "Ej. Piso"],
  ["material", "Material", "Ej. Porcelanato"],
  ["finish", "Acabado / color", "Ej. Beige mate"],
  ["dimensions", "Medidas", "Ej. 60 × 60 cm"],
] as const;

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
  userId,
}: {
  product: EditableProduct & Pick<ProductCardData, "images" | "rates">;
  client: SupabaseClient;
  onClose: () => void;
  onSaved: (value: EditableProduct) => void;
  userId: string;
}) {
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
      prices: product.prices ?? [],
    },
    (value) => !Object.keys(validate(value)).length,
  );
  const draft = cloud.value;
  const formRef = useRef<HTMLFormElement>(null);
  const focused = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [editingAmount, setEditingAmount] = useState<number | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const issues = validate(draft);
  const errors = Object.keys(issues);
  const busy = cloud.saving || cloud.loading;
  const full = draft.prices.length >= 30;

  useEffect(() => {
    if (!cloud.loading && !focused.current) {
      focused.current = true;
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    }
  }, [cloud.loading]);

  function close() {
    if (cloud.saving) return;
    if (cloud.loading || cloud.dirty || cloud.revision === (product.revision ?? 0)) onClose();
    else onSaved({ ...product, ...draft, revision: cloud.revision });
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

  function patchPrice(index: number, patch: Partial<Price>) {
    cloud.setValue((d) => ({
      ...d,
      prices: d.prices.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    }));
  }

  function addPrice() {
    const index = draft.prices.length;
    setRemoving(null);
    setSubmitted(false);
    cloud.setValue((d) => ({
      ...d,
      prices: [...d.prices, {
        city: "", unit: "unit", amount_cop: "", valid_from: "", valid_until: "",
      }],
    }));
    focus(`${index}-city`, true);
  }

  function removePrice(index: number) {
    cloud.setValue((d) => ({ ...d, prices: d.prices.filter((_, i) => i !== index) }));
    setRemoving(null);
    setTouched({});
    focus("add-price");
  }

  const status = cloud.loading ? "Recuperando borrador…"
    : cloud.saving ? "Guardando cambios…"
    : submitted && errors.length && !cloud.conflicted ? "Revisa los campos marcados para guardar."
    : cloud.dirty && errors.length && !cloud.conflicted ? "Completa los campos para guardar el borrador."
    : cloud.message;

  return (
    <Dialog className="form-dialog form-dialog-catalog" titleId="edit-product-title" onClose={close}>
      <form
        ref={formRef}
        className="form-editor"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || cloud.conflicted) return;
          setSubmitted(true);
          if (errors.length) {
            focus(errors.length > 1 ? "errors" : errors[0]);
            return;
          }
          void cloud.save();
        }}
      >
        <FormHeading
          id="edit-product-title"
          title="Editar ficha y precios"
          context={<><span className={styles.catalog}>Catálogo</span><span className={styles.mobileDraft}>Borrador privado</span></>}
          detail={product.sku}
          closeLabel="Cerrar editor"
          busy={cloud.saving}
          onClose={close}
        >
          <span className={styles.private}><LockSimpleIcon size={16} aria-hidden /> Borrador privado</span>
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
          <fieldset className={styles.details} disabled={cloud.loading}>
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
            </div>
          </fieldset>

          <fieldset className={styles.prices} disabled={cloud.loading} aria-labelledby="catalog-prices">
            <div className={styles.priceHeading}>
              <div>
                <h3 id="catalog-prices"><TagIcon aria-hidden size={21} /> Precios base</h3>
                <p>{full ? "Llegaste al límite de 30 tarifas." : "Define el precio por ciudad y fecha de ejecución."}</p>
              </div>
              <button id="catalog-add-price" type="button" onClick={addPrice} disabled={full}>
                <Icon name="plus" size={18} /> Añadir vigencia
              </button>
            </div>
            {!!product.rates?.length && <section className="mt-4 rounded-lg bg-slate-50 p-4" aria-labelledby="catalog-current-rates">
              <h4 id="catalog-current-rates" className="text-sm font-bold">Tarifas que usa la cotización hoy</h4>
              <RateList rates={product.rates} />
              <p className="mt-2 text-sm text-slate-600">{product.rates.some(rate => rate.test) && "Son precios de prueba, sin validez comercial. "}Lo que escribas aquí se guarda en tu borrador y no cambia estas tarifas.</p>
            </section>}
            {draft.prices.map((price, index) => {
              const city = field(`${index}-city`, "Ciudad", true, !!price.city && !cities.includes(price.city));
              const unit = field(`${index}-unit`, "Cobro por");
              const amount = field(`${index}-amount`, "Precio base (COP)");
              const from = field(`${index}-from`, "Desde");
              const until = field(`${index}-until`, "Hasta (incluido)");
              const number = index + 1;
              return (
                <fieldset key={index} className={styles.rate}>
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
                  </div>
                  <div className="form-field">
                    {amount.label}
                    <div className={styles.money}>
                      <span aria-hidden="true">$</span>
                      <input {...amount.attrs} inputMode="numeric" maxLength={24} placeholder="85.000"
                        value={editingAmount === index ? price.amount_cop : formatCOP(price.amount_cop)}
                        onFocus={() => setEditingAmount(index)}
                        onBlur={() => { setEditingAmount(null); amount.attrs.onBlur(); }}
                        onChange={(e) => patchPrice(index, { amount_cop: parseCOP(e.target.value) })} />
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
                    title="Quitar tarifa del borrador" aria-expanded={removing === index}
                    onClick={() => {
                      if (!price.city && !price.amount_cop && !price.valid_from && !price.valid_until)
                        return removePrice(index);
                      setRemoving(removing === index ? null : index);
                      if (removing !== index) focus("cancel-removal");
                    }}>
                    <TrashIcon size={20} aria-hidden />
                  </button>
                  {removing === index && (
                    <div className={styles.confirm} role="group" aria-label={`Quitar tarifa ${number}`}>
                      <span>¿Quitar la tarifa {number} del borrador?</span>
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

          {cloud.conflicted && (
            <div role="alert" className={styles.alert}>
              <strong>Hay dos versiones del borrador</strong>
              <p>Elige cuál conservar. Archivaremos una copia local antes de continuar.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" onClick={() => void cloud.resolve(true)}>Conservar mi edición</Button>
                <Button type="button" onClick={() => void cloud.resolve(false)}>Recuperar la versión del servidor</Button>
              </div>
            </div>
          )}
        </div>

        <footer className="form-footer">
          <p role="status" aria-atomic="true">
            {cloud.conflicted || (submitted && errors.length > 0)
              ? <WarningCircleIcon aria-hidden size={20} />
              : <CloudIcon aria-hidden size={20} />}
            {status}
          </p>
          <div>
            <Button type="button" disabled={cloud.saving} onClick={close}>Cerrar</Button>
            <Button type="submit" variant="primary" disabled={busy || cloud.conflicted || !cloud.dirty}>
              <FloppyDiskIcon aria-hidden size={18} />
              {cloud.saving ? "Guardando…" : "Guardar borrador"}
            </Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
