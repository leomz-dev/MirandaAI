import { rebasePrices, samePrices, shiftDate, type Price } from "./price-form.ts";

/** Tarifa a todo costo de una referencia. `valid_until` es el último día incluido. */
export type Rate = { city: string; unit: string; valid_from: string; valid_until: string | null; amount_cop: string; test?: boolean };
/** `rates` son las tarifas que usa la cotización; en productos publicados llegan como `prices`. */
export type Priced = { id?: string; unit?: string; prices?: readonly Rate[]; prices_base?: readonly Rate[]; rates?: readonly Rate[] };

/** El editor guarda como límite el día siguiente al último; aquí se muestra el último. */
export const toRates = (prices: readonly Price[]): Rate[] => prices.map(({ test, ...price }) =>
  ({ ...price, valid_until: shiftDate(price.valid_until, -1), ...(test ? { test } : {}) }));

/** En una referencia, `prices` son cambios propios: aquí se sabe si queda alguno que la cotización aún no usa. */
export function hasPendingPrices({ prices = [], prices_base = [], rates = [] }: Priced) {
  const live = rates.map((rate) => ({ ...rate, valid_until: shiftDate(rate.valid_until ?? "", 1) })) as Price[];
  return !samePrices(rebasePrices([...prices] as Price[], prices_base as Price[], live), live);
}

export const cop = (amount: number | string) => new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", maximumFractionDigits: 0,
}).format(Number(amount));
export const unitShort = (unit: string) => (unit === "m2" ? "m²" : unit === "ml" ? "ml" : "ud.");
export const ratePrice = (rate: Rate) => `${cop(rate.amount_cop)} / ${unitShort(rate.unit)}`;

/** Una referencia en revisión guarda en `prices` un borrador privado: nunca vale como tarifa. */
export const ratesOf = (product: Priced): readonly Rate[] =>
  product.rates ?? (product.id && !product.id.includes(":") ? product.prices ?? [] : []);

/** Tarifa única vigente en esa ciudad y fecha; si hay dudas no se muestra ninguna. */
export function rateFor(rates: readonly Rate[], city?: string, date?: string): Rate | null {
  if (!city || !date) return null;
  const found = rates.filter(r => r.city === city && r.valid_from <= date && (!r.valid_until || date <= r.valid_until));
  return found.length === 1 && Number(found[0].amount_cop) > 0 ? found[0] : null;
}
