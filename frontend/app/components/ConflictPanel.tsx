"use client";
import { projectTypeLabel } from "../../../backend/src/project-scope";
import { dateLabel, type Project, type Visit } from "../lib/types";
import { shownDecimal } from "../lib/decimal";
import { Button } from "./Button";

const projectFields = [
  ["name", "Nombre"], ["client", "Cliente"], ["city", "Ciudad"], ["date", "Fecha de visita"], ["executionDate", "Fecha de ejecución"],
  ["projectType", "Tipo de proyecto"], ["builderId", "Constructora"], ["builderProjectId", "Proyecto de la constructora"], ["builderUnitId", "Metraje"],
] as const;
const visitFields = [
  ["name", "Nombre"], ["space", "Espacio"], ["width", "Ancho"], ["length", "Largo"], ["wallHeight", "Altura del muro"],
  ["plumbing", "Puntos hidráulicos"], ["floor", "Estado del piso"], ["lighting", "Iluminación"],
] as const;

function shown(key: string, value?: string) {
  if (!value) return "Sin registrar";
  if (key === "date" || key === "executionDate") return dateLabel(value);
  if (key === "projectType") return projectTypeLabel(value);
  // Son identificadores: basta con decir que la elección es otra.
  if (key.startsWith("builder")) return "Una distinta";
  return ["width", "length", "wallHeight"].includes(key) ? `${shownDecimal(value)} m` : value;
}

/** Dos dispositivos cambiaron lo mismo: se muestra solo lo que difiere y se elige una versión. */
export function ConflictPanel({ project, mine, saved, busy, onResolve }: {
  /** El aviso sale en cualquier pantalla: siempre dice de qué proyecto habla. */
  project?: Project;
  mine?: Project | Visit;
  saved?: Project | Visit;
  busy: boolean;
  onResolve: (keepMine: boolean) => void;
}) {
  const visit = !!mine && "space" in mine;
  const read = (item: Project | Visit | undefined, key: string) => (item as Record<string, string | undefined> | undefined)?.[key] ?? "";
  const changed = (visit ? visitFields : projectFields).filter(([key]) => read(mine, key) !== read(saved, key));
  return <section role="alert" className="quote-issues mt-3">
    <h2 className="font-bold">{visit ? `El ambiente «${mine.name}» del proyecto «${project?.name}»` : `El proyecto «${project?.name}»`} se cambió desde otro dispositivo</h2>
    {project?.client && <p>Cliente: {project.client}.</p>}
    <p>Elige con cuál versión quieres seguir. La otra se reemplaza.</p>
    {changed.length > 0 && <table className="conflict-table">
      <thead><tr><th>Dato</th><th>En esta pantalla</th><th>Guardado</th></tr></thead>
      <tbody>{changed.map(([key, label]) => <tr key={key}>
        <th scope="row">{label}</th><td>{shown(key, read(mine, key))}</td><td>{shown(key, read(saved, key))}</td>
      </tr>)}</tbody>
    </table>}
    <div className="quote-flow-actions">
      <Button disabled={busy} onClick={() => onResolve(true)}>Dejar lo de esta pantalla</Button>
      <Button disabled={busy} onClick={() => onResolve(false)}>Usar lo guardado</Button>
    </div>
  </section>;
}
