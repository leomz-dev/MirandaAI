/** «12,5», «12.5» y «1.250,5» se guardan como 12.5 y 1250.5; un texto que no es número queda igual para señalarlo. */
export function canonicalDecimal(text: string): string {
  const clean = text.trim();
  return (clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean)
    .replace(/^\./, "0.").replace(/\.$/, "");
}
/** Con coma, como se escribe en Colombia. */
export const shownDecimal = (value: string) => value.includes(",") ? value : value.replace(".", ",");
