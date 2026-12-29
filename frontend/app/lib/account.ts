/** Iniciales para el avatar: las del nombre o, si aún no lo escribió, las del correo. */
export function initials(name?: string | null, email?: string | null): string {
  const words = name?.trim() ? name.trim().split(/\s+/) : (email ?? "").split("@")[0].split(/[._-]+/).filter(Boolean);
  const [first = "", last] = words;
  // Con dos apellidos, «Lina María Martínez Ríos», bastan la primera y la segunda palabra: LM.
  return (last ? first.slice(0, 1) + last.slice(0, 1) : first.slice(0, 2)).toLocaleUpperCase("es");
}
