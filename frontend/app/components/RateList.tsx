import { ratePrice, type Rate } from "../lib/rates";
import { dateLabel } from "../lib/types";

/** Tarifas por ciudad con su vigencia, tal como las usa la cotización. */
export function RateList({ rates }: { rates: readonly Rate[] }) {
  return <ul className="mt-2 grid gap-1 text-sm">
    {rates.map(rate => <li key={rate.city + rate.valid_from} className="flex flex-wrap justify-between gap-x-4">
      <span>{rate.city} · {dateLabel(rate.valid_from)}{rate.valid_until ? ` al ${dateLabel(rate.valid_until)}` : ""}</span>
      <strong>{ratePrice(rate)}{rate.test && " · precio de prueba"}</strong>
    </li>)}
  </ul>;
}
