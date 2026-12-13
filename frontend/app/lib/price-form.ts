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
};

/** The same city cannot have overlapping periods, even across billing units. */
export function priceIssues(prices: Price[], cities: readonly string[]) {
  const issues: Record<string, string> = {};
  prices.forEach((price, index) => {
    const { city, amount_cop, valid_from, valid_until } = price;
    if (!cities.includes(city)) {
      issues[`${index}-city`] = city
        ? `«${city}» ya no está disponible. Elige otra ciudad.`
        : "Selecciona una ciudad.";
    }
    if (!/^(0|[1-9][0-9]{0,11})$/.test(amount_cop))
      issues[`${index}-amount`] = "Ingresa un precio en pesos enteros de hasta 12 dígitos.";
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
