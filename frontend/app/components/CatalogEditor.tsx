"use client";
import { useState, useEffect, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Dialog } from "./Dialog";
import { formatCOP, parseCOP, shiftDate } from "../lib/price-form";
import { useCloudDraft } from "../lib/useCloudDraft";
type Price = {
  city: string;
  unit: "unit" | "m2" | "ml";
  amount_cop: string;
  valid_from: string;
  valid_until: string;
};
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
export function CatalogEditor({
  product,
  client,
  onClose,
  onSaved,
  userId,
}: {
  product: EditableProduct;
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
    (d) =>
      !!d.name.trim() &&
      !!d.category.trim() &&
      d.prices.every(
        (p, i) =>
          !!p.city.trim() &&
          /^(0|[1-9][0-9]{0,11})$/.test(p.amount_cop) &&
          !!shiftDate(p.valid_from, 0) &&
          !!shiftDate(p.valid_until, 0) &&
          p.valid_until > p.valid_from &&
          !d.prices
            .slice(0, i)
            .some(
              (q) =>
                q.city.trim().toLowerCase() === p.city.trim().toLowerCase() &&
                p.valid_from < q.valid_until &&
                q.valid_from < p.valid_until,
            ),
      ),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!cloud.loading && !focused.current) {
      focused.current = true;
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [cloud.loading]);
  const draft = { ...cloud.value, revision: cloud.revision };
  const setDraft = cloud.setValue;
  const busy = cloud.saving;
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  function close() {
    if (busy) return;
    if (!cloud.dirty) onSaved({ ...product, ...draft });
    else onClose();
  }
  function validate() {
    const issues: Record<string, string> = {};
    if (!draft.name.trim()) issues.name = "Escribe un nombre.";
    if (!draft.category.trim()) issues.category = "Escribe una categoría.";
    draft.prices.forEach((p, i) => {
      if (!p.city.trim()) issues[`${i}-city`] = "Escribe una ciudad.";
      if (!/^(0|[1-9][0-9]{0,11})$/.test(p.amount_cop))
        issues[`${i}-amount`] = "Usa pesos enteros hasta 12 dígitos.";
      if (!shiftDate(p.valid_from, 0))
        issues[`${i}-from`] = "Selecciona la fecha inicial.";
      if (!shiftDate(p.valid_until, 0) || p.valid_until <= p.valid_from)
        issues[`${i}-until`] = "El final debe ser igual o posterior al inicio.";
      draft.prices.slice(0, i).forEach((q) => {
        if (
          q.city.trim().toLowerCase() === p.city.trim().toLowerCase() &&
          q.unit === p.unit &&
          p.valid_from < q.valid_until &&
          q.valid_from < p.valid_until
        )
          issues[`${i}-from`] =
            "Se cruza con otra vigencia para esta ciudad y unidad.";
      });
    });
    setInvalid(issues);
    if (Object.keys(issues).length) {
      setError("Revisa los campos indicados.");
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return false;
    }
    return true;
  }
  function attrs(id: string) {
    return {
      "aria-invalid": !!invalid[id],
      "aria-describedby": invalid[id] ? `field-${id}` : undefined,
    };
  }
  function hint(id: string) {
    return invalid[id] ? (
      <span id={`field-${id}`} className="mt-1 block text-sm text-red-800">
        {invalid[id]}
      </span>
    ) : null;
  }
  function patchPrice(index: number, patch: Partial<Price>) {
    setInvalid({});
    setDraft((d) => ({
      ...d,
      prices: d.prices.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    }));
  }
  return (
    <Dialog wide titleId="edit-product-title" onClose={close}>
      <form
        ref={formRef}
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (validate()) {
            setError("");
            await cloud.save();
          }
        }}
        className="space-y-5"
      >
        <h2 id="edit-product-title" className="text-xl font-bold">
          Editar {product.sku}
        </h2>
        <p className="text-sm text-slate-600">
          Borrador privado con guardado automático en Supabase. No se publica ni
          se aplica a cotizaciones.
        </p>
        <fieldset disabled={cloud.loading} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            {(
              ["name", "category", "material", "finish", "dimensions"] as const
            ).map((key, i) => (
              <label key={key} className="text-sm">
                {
                  [
                    "Nombre",
                    "Categoría",
                    "Material",
                    "Acabado / color",
                    "Medidas",
                  ][i]
                }
                <input
                  aria-label={
                    [
                      "Nombre",
                      "Categoría",
                      "Material",
                      "Acabado / color",
                      "Medidas",
                    ][i]
                  }
                  {...attrs(key)}
                  required={key === "name" || key === "category"}
                  maxLength={500}
                  value={draft[key]}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, [key]: e.target.value }))
                  }
                  className="mt-1 block w-full rounded border p-2"
                />
                {hint(key)}
              </label>
            ))}
          </div>
          <h3 className="font-bold">Precios base por vigencia</h3>
          <p className="text-xs text-slate-600">
            COP por unidad o m², ciudad y fechas de ejecución. El último día
            indicado está incluido. Puedes configurar 2026 y 2028 por separado;
            no se extrapolan tarifas.
          </p>
          {draft.prices.map((price, index) => (
            <fieldset
              key={index}
              className="grid gap-3 rounded-lg border p-3 md:grid-cols-2"
            >
              <legend className="px-1 text-sm">Tarifa {index + 1}</legend>
              <label className="text-sm">
                Ciudad
                <input
                  aria-label="Ciudad"
                  {...attrs(`${index}-city`)}
                  required
                  maxLength={100}
                  value={price.city}
                  onChange={(e) => patchPrice(index, { city: e.target.value })}
                  className="mt-1 block w-full rounded border p-2"
                />
                {hint(`${index}-city`)}
              </label>
              <label className="text-sm">
                Cobro por
                <select
                  value={price.unit}
                  onChange={(e) =>
                    patchPrice(index, { unit: e.target.value as Price["unit"] })
                  }
                  className="mt-1 block w-full rounded border p-2"
                >
                  <option value="unit">Unidad</option>
                  <option value="m2">Metro cuadrado (m²)</option>
                  <option value="ml">Metro lineal (ml)</option>
                </select>
              </label>
              <label className="text-sm">
                Precio base (COP)
                <input
                  aria-label="Precio base (COP)"
                  {...attrs(`${index}-amount`)}
                  required
                  inputMode="numeric"
                  maxLength={24}
                  placeholder="Ej. 85.000"
                  value={formatCOP(price.amount_cop)}
                  onChange={(e) =>
                    patchPrice(index, { amount_cop: parseCOP(e.target.value) })
                  }
                  className="mt-1 block w-full rounded border p-2"
                />
                {hint(`${index}-amount`)}
                <span className="text-xs">Pesos colombianos enteros.</span>
              </label>
              <label className="text-sm">
                Desde
                <input
                  aria-label="Desde"
                  {...attrs(`${index}-from`)}
                  required
                  type="date"
                  value={price.valid_from}
                  onChange={(e) =>
                    patchPrice(index, { valid_from: e.target.value })
                  }
                  className="mt-1 block w-full rounded border p-2"
                />
                {hint(`${index}-from`)}
              </label>
              <label className="text-sm">
                Válido hasta (incluido)
                <input
                  aria-label="Válido hasta (incluido)"
                  {...attrs(`${index}-until`)}
                  required
                  type="date"
                  min={price.valid_from}
                  value={shiftDate(price.valid_until, -1)}
                  onChange={(e) =>
                    patchPrice(index, {
                      valid_until: shiftDate(e.target.value, 1),
                    })
                  }
                  className="mt-1 block w-full rounded border p-2"
                />
                {hint(`${index}-until`)}
              </label>
              <p className="text-sm text-slate-600 md:col-span-2">
                {price.city || "Ciudad pendiente"} · ${" "}
                {formatCOP(price.amount_cop) || "—"} COP /{" "}
                {price.unit === "m2" ? "m²" : "unidad"} ·{" "}
                {price.valid_from || "Inicio pendiente"} a{" "}
                {shiftDate(price.valid_until, -1) || "Fin pendiente"}
              </p>
              <button
                type="button"
                onClick={() => {
                  setDraft((d) => ({
                    ...d,
                    prices: d.prices.filter((_, i) => i !== index),
                  }));
                }}
                className="text-sm underline"
              >
                Quitar tarifa del borrador
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            disabled={draft.prices.length >= 30}
            onClick={() => {
              setDraft((d) => ({
                ...d,
                prices: [
                  ...d.prices,
                  {
                    city: "",
                    unit: "unit",
                    amount_cop: "",
                    valid_from: "",
                    valid_until: "",
                  },
                ],
              }));
            }}
            className="rounded border p-2"
          >
            Añadir vigencia
          </button>
        </fieldset>
        {cloud.conflicted && (
          <div role="alert" className="status-note">
            <p>
              Hay dos revisiones diferentes. Elige qué conservar; se archivará
              la copia local antes de resolver.
            </p>
            <button
              type="button"
              onClick={() => void cloud.resolve(true)}
              className="rounded border p-2"
            >
              Conservar mi edición sobre la última revisión
            </button>
            <button
              type="button"
              onClick={() => void cloud.resolve(false)}
              className="rounded border p-2"
            >
              Usar última versión de Supabase
            </button>
          </div>
        )}
        <p role="status" className="status-note">
          {cloud.message}
          {cloud.dirty && !busy
            ? " Completa los campos válidos para sincronizar."
            : ""}
        </p>
        {error && (
          <p role="alert" className="rounded bg-red-50 p-3 text-sm">
            {error} Los cambios siguen en este formulario.
          </p>
        )}
        <div className="flex gap-3">
          <button disabled={busy} className="rounded bg-amber-300 p-3">
            {busy ? "Guardando…" : "Guardar ahora en Supabase"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={close}
            className="rounded border p-3"
          >
            Cerrar
          </button>
        </div>
      </form>
    </Dialog>
  );
}
