"use client";

import { areaLabel, usePlanUrl, type BuilderUnit } from "../lib/useProjectTypes";

/** Plano oficial del metraje elegido en Obra gris, publicado por la constructora. */
export function BuilderPlan({ unit, projectName, compact = false }: {
  unit: BuilderUnit;
  projectName?: string;
  compact?: boolean;
}) {
  const { url, failed } = usePlanUrl(unit.plan_path);
  const title = `${unit.plan_path ? "Plano " : ""}${projectName ? projectName + " · " : ""}${areaLabel(unit.area_m2)}`;
  return (
    <figure className={compact ? "builder-plan builder-plan-compact" : "builder-plan"} aria-label={title}>
      {!unit.plan_path ? (
        <p className="builder-plan-empty">Este metraje aún no tiene plano oficial cargado.</p>
      ) : failed ? (
        <p className="builder-plan-empty">No se pudo cargar el plano. Inténtalo de nuevo más tarde.</p>
      ) : !url ? (
        <p className="builder-plan-empty" aria-live="polite">Cargando plano…</p>
      ) : (
        <a href={url} target="_blank" rel="noreferrer" title="Abrir el plano en tamaño completo">
          {/* El enlace es firmado y temporal; next/image no aplica a URLs de Storage privadas. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={title} loading="lazy" />
        </a>
      )}
      <figcaption>
        <strong>{title}</strong>
        {unit.plan_label ? <span> · Referencia de la constructora: {unit.plan_label}</span> : null}
      </figcaption>
    </figure>
  );
}
