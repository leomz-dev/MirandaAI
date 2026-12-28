/** UI dates are inclusive; the backend contract remains [valid_from, valid_until). */
export function shiftDate(value: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T12:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    return "";
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function formatCOP(value: string) {
  return /^\d{1,12}$/.test(value)
    ? new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(
        Number(value),
      )
    : value;
}
export function parseCOP(value: string) {
  const clean = value.replace(/COP|\$|\s/gi, "");
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,00)?$/.test(clean)) return value;
  return clean
    .replaceAll(".", "")
    .replace(/,00$/, "")
    .replace(/^0+(?=\d)/, "");
}

export type Price = {
  city: string;
  unit: "unit" | "m2" | "ml";
  amount_cop: string;
  valid_from: string;
  valid_until: string;
  /** Inventado para probar: la cotización lo avisa hasta que alguien lo cambie o lo confirme. */
  test?: boolean;
};

const crosses = (a: Price, b: Price) =>
  a.city === b.city && a.valid_from < b.valid_until && b.valid_from < a.valid_until;

/** Lo que queda de `price` fuera de las fechas de `change`. Un cambio con fechas incompletas aún no quita nada. */
const outside = (price: Price, change: Price): Price[] =>
  !change.valid_from || change.valid_until <= change.valid_from || !crosses(price, change) ? [price] : [
    ...(price.valid_from < change.valid_from ? [{ ...price, valid_until: change.valid_from }] : []),
    ...(change.valid_until < price.valid_until ? [{ ...price, valid_from: change.valid_until }] : []),
  ];

const rateKey = (p: Price) =>
  [p.city, p.valid_from, p.valid_until, p.unit, p.amount_cop, !!p.test].join("|");

export function samePrices(a: readonly Price[], b: readonly Price[]) {
  const key = (list: readonly Price[]) => list.map(rateKey).sort().join("\n");
  return key(a) === key(b);
}

/**
 * Lleva a las tarifas de ahora (`live`) los cambios hechos sobre las de antes (`base`).
 * Lo que no cambié no es mío: si otra persona lo cambió o lo retiró, vale lo suyo.
 * Donde los dos tocamos la misma ciudad y fechas queda lo mío, sin guardar, para que yo decida.
 */
export function rebasePrices(mine: Price[], base: readonly Price[], live: readonly Price[]): Price[] {
  if (samePrices(base, live)) return mine;
  const has = (list: readonly Price[], price: Price) => list.some((p) => rateKey(p) === rateKey(price));
  const added = mine.filter((price) => !has(base, price));
  const removed = base.filter((price) => !has(mine, price));
  const theirs = live.filter((price) => !has(base, price));
  return [
    ...added,
    ...live.filter((price) => has(base, price) && has(mine, price)),
    ...[...added, ...removed].reduce((left, change) => left.flatMap((price) => outside(price, change)), theirs),
  ].sort((a, b) => a.city.localeCompare(b.city, "es") || a.valid_from.localeCompare(b.valid_from));
}
const unitNames = { unit: "unidad", m2: "m²", ml: "metro lineal" };

/** The same city cannot have overlapping periods and a reference has a single billing unit. */
export function priceIssues(prices: Price[], cities: readonly string[]) {
  const issues: Record<string, string> = {};
  prices.forEach((price, index) => {
    const { city, unit, amount_cop, valid_from, valid_until } = price;
    if (!cities.includes(city)) {
      issues[`${index}-city`] = city
        ? `«${city}» ya no está disponible. Elige otra ciudad.`
        : "Selecciona una ciudad.";
    }
    if (unit !== prices[0].unit)
      issues[`${index}-unit`] = `Debe cobrarse igual que la tarifa 1: por ${unitNames[prices[0].unit]}.`;
    if (!/^[1-9][0-9]{0,11}$/.test(amount_cop))
      issues[`${index}-amount`] = "Ingresa un precio en pesos enteros, mayor que cero y de hasta 12 dígitos.";
    if (!shiftDate(valid_from, 0))
      issues[`${index}-from`] = "Selecciona la fecha de inicio.";
    if (!shiftDate(valid_until, 0))
      issues[`${index}-until`] = "Selecciona la fecha final.";
    else if (valid_until <= valid_from)
      issues[`${index}-until`] = "La fecha final no puede ser anterior al inicio.";
    if (city && !issues[`${index}-from`] && !issues[`${index}-until`]) {
      const overlap = prices.findIndex((other, i) =>
        i < index && other.city === city && other.valid_from && other.valid_until > other.valid_from &&
        valid_from < other.valid_until && other.valid_from < valid_until
      );
      if (overlap !== -1)
        issues[`${index}-from`] = `Las fechas se cruzan con la tarifa ${overlap + 1} de ${city}.`;
    }
  });
  return issues;
}
