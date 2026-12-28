/** Vista de una zona en obra gris, levantada a partir del plano. `shows` dice qué aparatos se alcanzan a ver. */
export type PlanView = { id: string; storage_key: string; shows: string[]; url: string | null };

const names: Record<string, string> = {
  meson: "mesón", lavadero: "lavadero", lavamanos: "lavamanos", sanitario: "sanitario", ducha: "ducha", ventana: "ventana", balcon: "balcón",
};
const list = new Intl.ListFormat("es", { type: "conjunction" });

/** «Vista 1: mesón y ventana». Las puertas ayudan a elegir la vista, pero no la distinguen. */
export function viewName(view: Pick<PlanView, "shows">, index: number) {
  const seen = view.shows.flatMap(s => names[s] ?? []);
  return `Vista ${index + 1}${seen.length ? `: ${list.format(seen)}` : ""}`;
}

// De lo más concreto a lo más general: cuenta la primera regla que coincide con el nombre o, si no, con la zona.
// Las zonas son los títulos agrupados del catálogo («Muebles», «Aparatos sanitarios»).
const needs: [RegExp, string[]][] = [
  [/aparatos sanitarios|sanitario \/ lavamanos/, ["sanitario", "lavamanos"]],
  [/lavamanos|mueble de bano/, ["lavamanos"]],
  [/lavaplatos|meson|encimera/, ["meson"]],
  [/lavadero|labores|ropas/, ["lavadero"]],
  [/ducha/, ["ducha"]],
  [/sanitario/, ["sanitario"]],
  [/puerta/, ["puerta"]],
  [/grifer/, ["meson", "lavadero", "lavamanos", "ducha"]],
  [/mueble/, ["meson", "lavamanos"]],
];
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
/** Lo que debe verse para reconocer un elemento. Pisos, muros y techos se ven en todas las vistas. */
function needed(item: { target: string; name: string }): string[] {
  if (/^(piso|pared|muro|cielo raso|techo)/.test(plain(item.target))) return [];
  const rule = (text: string) => needs.find(([word]) => word.test(plain(text)))?.[1];
  return rule(item.name) ?? rule(item.target) ?? [];
}

/** La vista donde se alcanza a ver más de lo elegido; si empatan, la primera, que es la más completa. */
export function bestView<T extends Pick<PlanView, "shows">>(views: T[], items: { target: string; name: string }[]): T | undefined {
  const wanted = items.map(needed);
  const score = (view: T) => wanted.filter(shows => shows.some(s => view.shows.includes(s))).length;
  return views.reduce<T | undefined>((best, view) => (!best || score(view) > score(best) ? view : best), undefined);
}
