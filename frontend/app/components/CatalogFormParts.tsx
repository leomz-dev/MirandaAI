"use client";

import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { ProductPhoto, type ProductCardData } from "./ProductCard";
import { formatCOP, parseCOP, shiftDate, type Price } from "../lib/price-form";
import { cities } from "../lib/types";
import styles from "./CatalogEditor.module.css";

// Piezas de la ficha de catálogo: las usan la de una referencia importada y la de una creada en la aplicación.

export const detailFields = [
  ["name", "Nombre", "Nombre comercial"],
  ["category", "Categoría", "Ej. Piso"],
  ["material", "Material", "Ej. Porcelanato"],
  ["finish", "Acabado / color", "Ej. Beige mate"],
  ["dimensions", "Medidas", "Ej. 60 × 60 cm"],
] as const;

export function ReferencePhoto({ product }: { product: ProductCardData }) {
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

/** Campos, avisos y foco de la ficha. Un campo avisa al salir de él o al intentar guardar. */
export function useCatalogForm(issues: Record<string, string>) {
  const formRef = useRef<HTMLFormElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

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

  return { formRef, submitted, setSubmitted, untouch: () => setTouched({}), focus, field };
}
export type CatalogForm = ReturnType<typeof useCatalogForm>;

export function ErrorSummary({ form, issues }: { form: CatalogForm; issues: Record<string, string> }) {
  const errors = Object.keys(issues);
  if (!form.submitted || errors.length < 2) return null;
  return (
    <div id="catalog-errors" tabIndex={-1} className={styles.alert} role="alert">
      <strong>Revisa {errors.length} campos antes de guardar</strong>
      <ul>
        {errors.map((key) => (
          <li key={key}>
            <button type="button" onClick={() => form.focus(key)}>
              {key.includes("-") && `Tarifa ${Number(key.split("-")[0]) + 1} · `}
              {issues[key]}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Precio en pesos. Al editarlo se ve sin puntos y seleccionado: lo escrito reemplaza lo anterior. */
export function MoneyInput({ attrs, value, placeholder, onChange }: {
  attrs: ReturnType<CatalogForm["field"]>["attrs"];
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className={styles.money}>
      <span aria-hidden="true">$</span>
      <input {...attrs} inputMode="numeric" maxLength={24} placeholder={placeholder}
        value={editing ? value : formatCOP(value)}
        onFocus={(e) => {
          // Al quitar los puntos se pierde la selección y lo escrito se sumaría al precio anterior.
          flushSync(() => setEditing(true));
          e.target.select();
        }}
        onBlur={() => { setEditing(false); attrs.onBlur(); }}
        onChange={(e) => onChange(parseCOP(e.target.value))} />
    </div>
  );
}

/** Tarifas por ciudad y fecha de ejecución. */
export function PriceFields({ prices, form, edit, disabled, help, children }: {
  prices: Price[];
  form: CatalogForm;
  edit: (change: (prices: Price[]) => Price[]) => void;
  disabled: boolean;
  help: string;
  children?: ReactNode;
}) {
  const { field, focus } = form;
  const [removing, setRemoving] = useState<number | null>(null);
  const full = prices.length >= 30;

  function patchPrice(index: number, patch: Partial<Price>) {
    edit((list) => list.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  }

  function addPrice() {
    const index = prices.length;
    setRemoving(null);
    form.setSubmitted(false);
    edit((list) => [...list, {
      city: "", unit: list[0]?.unit ?? "unit", amount_cop: "", valid_from: "", valid_until: "",
    }]);
    focus(`${index}-city`, true);
  }

  function removePrice(index: number) {
    edit((list) => list.filter((_, i) => i !== index));
    setRemoving(null);
    form.untouch();
    focus("add-price");
  }

  return (
    <fieldset className={styles.prices} disabled={disabled} aria-labelledby="catalog-prices">
      <div className={styles.priceHeading}>
        <div>
          <h3 id="catalog-prices" tabIndex={-1}><TagIcon aria-hidden size={21} /> Precios a todo costo</h3>
          <p>{full ? "Llegaste al límite de 30 tarifas." : help}</p>
        </div>
        <button id="catalog-add-price" type="button" onClick={addPrice} disabled={full}>
          <Icon name="plus" size={18} /> Añadir vigencia
        </button>
      </div>
      {children}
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
              <MoneyInput attrs={amount.attrs} placeholder="85.000" value={price.amount_cop}
                onChange={(amount_cop) => patchPrice(index, { amount_cop, test: undefined })} />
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
  );
}
