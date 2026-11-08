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
