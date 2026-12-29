import type { BaseFinishPrice } from "../../../backend/src/catalog-editor.ts";
import type { GeneralFinish } from "../../../backend/src/general-prices.ts";

export type BasePrice = BaseFinishPrice;
export type Amount = { amount_cop: string; /** Inventado para probar: la cotización lo avisa. */ test?: boolean };
/** Precios que valen entre las mismas fechas. `valid_until` es el día siguiente al último, como en la base. */
export type Period = { valid_from: string; valid_until: string; amounts: Record<string, Amount> };

/** Sirve también como parte de un `id` de la página. */
export const finishKey = ({ item, finish }: GeneralFinish) => `${item}-${finish}`;

export function toPeriods(prices: readonly BasePrice[]): Period[] {
  const periods: Period[] = [];
  for (const { valid_from, valid_until, amount_cop, test, ...finish } of prices) {
    let period = periods.find((p) => p.valid_from === valid_from && p.valid_until === (valid_until ?? ""));
    if (!period) periods.push(period = { valid_from, valid_until: valid_until ?? "", amounts: {} });
    period.amounts[finishKey(finish)] = { amount_cop, ...(test ? { test } : {}) };
  }
  return periods.sort((a, b) => a.valid_from.localeCompare(b.valid_from) || a.valid_until.localeCompare(b.valid_until));
}

const priced = (period: Period) => Object.entries(period.amounts).filter(([, amount]) => amount.amount_cop);

/** Un campo vacío es un acabado sin precio: no se guarda. */
export const toPrices = (periods: readonly Period[]): BasePrice[] => periods.flatMap((period) => priced(period).map(([key, amount]) => {
  const [item, finish] = key.split("-");
  return { item: item as BasePrice["item"], finish, ...amount, valid_from: period.valid_from, valid_until: period.valid_until };
}));

export function sameBasePrices(a: readonly BasePrice[], b: readonly BasePrice[]) {
  const text = (list: readonly BasePrice[]) => list.map((p) =>
    [p.item, p.finish, p.amount_cop, p.valid_from, p.valid_until ?? "", !!p.test].join("|")).sort().join("\n");
  return text(a) === text(b);
}

/** Vigencia que se muestra al abrir: la de hoy, la próxima o la última. */
export const currentPeriod = (periods: readonly Period[], today: string) => {
  const index = periods.findIndex((period) => period.valid_until > today);
  return index === -1 ? Math.max(0, periods.length - 1) : index;
};

/** Problemas por campo: `0-from`, `0-until` o el acabado, `0-muros-estucado_liso`. */
export function periodIssues(periods: readonly Period[]) {
  const issues: Record<string, string> = {};
  periods.forEach((period, index) => {
    const amounts = priced(period), { valid_from, valid_until } = period;
    if (!amounts.length) return;
    if (!valid_from) issues[`${index}-from`] = "Selecciona la fecha de inicio.";
    if (!valid_until) issues[`${index}-until`] = "Selecciona la fecha final.";
    else if (valid_from && valid_until <= valid_from) issues[`${index}-until`] = "La fecha final no puede ser anterior al inicio.";
    else if (valid_from && periods.slice(0, index).some((other) => valid_from < other.valid_until && other.valid_from < valid_until
      && priced(other).some(([key]) => period.amounts[key]?.amount_cop)))
      issues[`${index}-from`] = "Las fechas se cruzan con otra vigencia que ya tiene precio para estos acabados.";
    for (const [key, { amount_cop }] of amounts)
      if (!/^[1-9][0-9]{0,11}$/.test(amount_cop)) issues[`${index}-${key}`] = "Usa pesos enteros, mayores que cero y de hasta 12 dígitos.";
  });
  return issues;
}
