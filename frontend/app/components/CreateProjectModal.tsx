"use client";

import { useState, type FormEvent } from "react";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { localDate } from "../lib/drafts";
import { cities, type Project } from "../lib/types";
import { DEFAULT_PROJECT_TYPE, projectTypes } from "../../../backend/src/project-scope";
import { areaLabel, useBuilders, useProjectTypes } from "../lib/useProjectTypes";
import { BuilderPlan } from "./BuilderPlan";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { FormHeading } from "./FormUI";
import { Icon } from "./Icon";

const fields = {
  name: ["Nombre del proyecto", "Escribe el nombre del proyecto."],
  client: ["Cliente", "Indica el nombre del cliente."],
  city: ["Ciudad", "Selecciona una ciudad."],
  date: ["Fecha de visita", "Indica la fecha de la visita."],
  executionDate: ["Fecha prevista de ejecución", ""],
  projectType: ["Tipo de proyecto", "Elige el tipo de proyecto."],
  builderId: ["Constructora", "Selecciona la constructora."],
  builderProjectId: ["Proyecto de la constructora", "Selecciona el proyecto de la constructora."],
  builderUnitId: ["Metraje", "Selecciona el metraje del apartamento."],
} as const;
type Field = keyof typeof fields;
type Values = Pick<Project, Field>;

const builderFields: Field[] = ["builderId", "builderProjectId", "builderUnitId"];
function issues(values: Values) {
  // Constructora, proyecto y metraje solo se exigen en Obra gris.
  // El formulario ya selecciona Remodelación por defecto.
  return (Object.keys(fields) as Field[]).filter(key => fields[key][1] && key !== "projectType" && !values[key]?.trim() &&
    (!builderFields.includes(key) || values.projectType === "obra_gris"));
}

export function ProjectFields({ values, onChange, creating = false, submitted = false }: {
  values: Values;
  onChange: (key: Field, value: string) => void;
  creating?: boolean;
  submitted?: boolean;
}) {
  const errors = issues(values);
  const typesReady = useProjectTypes(values.builderId !== undefined);
  const { catalog, failed } = useBuilders(typesReady);
  const id = (key: Field) => (creating ? "new" : "edit") + "-project-" + key;
  // Al editar, Obra gris solo se guarda cuando ya hay constructora, proyecto y metraje:
  // mientras tanto la elección queda en este formulario y el autoguardado no la envía.
  const [pending, setPending] = useState<null | { builderId: string; builderProjectId: string }>(null);
  const shown: Values = pending
    ? { ...values, projectType: "obra_gris", builderId: pending.builderId, builderProjectId: pending.builderProjectId, builderUnitId: "" }
    : values;
  const type = shown.projectType || DEFAULT_PROJECT_TYPE;
  // Solo lo publicado, y el metraje que este proyecto ya tenía aunque se haya retirado.
  const offered = (catalog?.units ?? []).filter(u => u.active !== false || u.id === values.builderUnitId);
  const projects = (catalog?.projects ?? []).filter(p => offered.some(u => u.builder_project_id === p.id));
  const builders = (catalog?.builders ?? []).filter(b => projects.some(p => p.builder_id === b.id));
  const builderProjects = projects.filter(p => p.builder_id === shown.builderId);
  const unitsOf = (projectId?: string) => offered.filter(u => u.builder_project_id === projectId);
  const units = unitsOf(shown.builderProjectId);
  const unit = units.find(u => u.id === shown.builderUnitId);
  const obraGrisReady = builders.length > 0;

  function commit(builderId: string, builderProjectId: string, builderUnitId: string) {
    onChange("projectType", "obra_gris");
    onChange("builderId", builderId);
    onChange("builderProjectId", builderProjectId);
    onChange("builderUnitId", builderUnitId);
    setPending(null);
  }

  function choose(key: Field, value: string) {
    // Si el proyecto tiene un solo metraje, se elige solo.
    const only = key === "builderProjectId" ? unitsOf(value) : [];
    const single = only.length === 1 ? only[0].id : "";
    if (key === "projectType") {
      if (value === "obra_gris" && !creating) return setPending({ builderId: "", builderProjectId: "" });
      setPending(null);
      onChange("projectType", value);
      onChange("builderId", "");
      onChange("builderProjectId", "");
      onChange("builderUnitId", "");
    } else if (pending) {
      if (key === "builderId") return setPending({ builderId: value, builderProjectId: "" });
      if (key === "builderProjectId") {
        return single ? commit(pending.builderId, value, single) : setPending({ ...pending, builderProjectId: value });
      }
      if (key === "builderUnitId" && value) commit(pending.builderId, pending.builderProjectId, value);
    } else if (key === "builderId") {
      onChange("builderId", value);
      onChange("builderProjectId", "");
      onChange("builderUnitId", "");
    } else if (key === "builderProjectId") {
      onChange("builderProjectId", value);
      onChange("builderUnitId", single);
    } else onChange(key, value);
  }

  function field(key: Field, wide = false) {
    const [label, message] = fields[key];
    if (key === "projectType" && creating) {
      const helpId = id(key) + "-help";
      return (
        <fieldset className="measure-options project-type-options col-span-full" aria-describedby={helpId}>
          <legend className="form-caption">{label} <span aria-hidden className="form-required" /></legend>
          <input type="hidden" name={key} value={type} />
          <div>
            {projectTypes.map(option => {
              const selected = type === option.id;
              return (
                <button key={option.id} type="button" aria-pressed={selected}
                  disabled={option.id === "obra_gris" && !obraGrisReady}
                  onClick={() => { if (!selected) choose(key, option.id); }}>
                  {selected && <Icon name="check" size={16} />}{option.label}
                </button>
              );
            })}
          </div>
          <p id={helpId} className="form-help" role="status">
            {failed ? "No se pudieron cargar las constructoras para Obra gris. Inténtalo más tarde."
              : !catalog ? "Cargando las constructoras para Obra gris…"
              : !obraGrisReady ? "Obra gris estará disponible cuando se registren constructoras."
              : type === "obra_gris" ? "Usa el plano de la constructora y el precio cerrado por metraje."
              : "Mide cada ambiente para cotizar sus acabados."}
          </p>
        </fieldset>
      );
    }
    const required = !!message;
    const invalid = errors.includes(key) && (!creating || submitted);
    const attrs = {
      id: id(key), name: key, required, value: shown[key] ?? "",
      "aria-invalid": invalid,
      "aria-describedby": invalid ? id(key) + "-error" : !required || key === "projectType" ? id(key) + "-help" : undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => choose(key, e.target.value),
    };
    return (
      <div className={wide ? "form-field col-span-full" : "form-field"}>
        <label htmlFor={attrs.id}>
          {label}
          {required ? <span aria-hidden className="form-required" /> : <span className="form-optional"> (opcional)</span>}
        </label>
        {key === "projectType" ? (
          <select {...attrs} value={type}>
            {projectTypes.map(option => (
              <option key={option.id} value={option.id} disabled={option.id === "obra_gris" && !obraGrisReady && type !== "obra_gris"}>
                {option.label}{option.id === "obra_gris" && !obraGrisReady && type !== "obra_gris" ? (catalog ? " · faltan constructoras" : " · cargando constructoras") : ""}
              </option>
            ))}
          </select>
        ) : key === "builderId" ? (
          <select {...attrs}>
            <option value="" disabled>Selecciona la constructora</option>
            {builders.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        ) : key === "builderProjectId" ? (
          <select {...attrs} disabled={!shown.builderId}>
            <option value="" disabled>{!shown.builderId ? "Elige primero la constructora" : "Selecciona el proyecto"}</option>
            {builderProjects.map(p => <option key={p.id} value={p.id}>{p.name}{p.city ? ` · ${p.city}` : ""}</option>)}
          </select>
        ) : key === "builderUnitId" ? (
          <select {...attrs} disabled={!shown.builderProjectId}>
            <option value="" disabled>{!shown.builderProjectId ? "Elige primero el proyecto" : "Selecciona el metraje"}</option>
            {units.map(u => <option key={u.id} value={u.id}>{areaLabel(u.area_m2)}{u.plan_path ? "" : " · sin plano"}{u.active === false ? " · ya no se ofrece" : ""}</option>)}
          </select>
        ) : key === "city" ? (
          <select {...attrs}>
            <option value="" disabled>Selecciona una ciudad</option>
            {values.city && !cities.includes(values.city) && <option>{values.city}</option>}
            {cities.map(city => <option key={city}>{city}</option>)}
          </select>
        ) : (
          <input {...attrs} type={key === "date" || key === "executionDate" ? "date" : "text"}
            placeholder={key === "name" ? "Ej. Renovación apartamento" : key === "client" ? "Nombre del cliente" : undefined} />
        )}
        {invalid && <span className="form-error" id={attrs.id + "-error"}>{message}</span>}
      </div>
    );
  }

  return (
    <>
      {submitted && errors.length > 1 && (
        <div role="alert" tabIndex={-1} className="form-alert" id="project-errors">
          <strong>Completa estos campos para crear el proyecto</strong>
          <ul>{errors.map(key => (
            <li key={key}><button type="button" onClick={() => document.getElementById(id(key))?.focus()}>
              {fields[key][0]}
            </button></li>
          ))}</ul>
        </div>
      )}
      <div className="form-block form-grid">
        {field("name", true)}
        {field("client")}
        {field("city")}
        {typesReady && field("projectType")}
        {typesReady && type === "obra_gris" && field("builderId", creating)}
        {typesReady && type === "obra_gris" && field("builderProjectId")}
        {typesReady && type === "obra_gris" && field("builderUnitId")}
        {typesReady && !creating && (
          <p id={id("projectType") + "-help"} className="form-help col-span-full">
            Remodelación se cotiza midiendo cada ambiente; Obra gris es un apartamento de constructora, con su plano y un precio cerrado por metraje.
            {failed ? " No se pudo leer la lista de constructoras; inténtalo de nuevo más tarde." :
              catalog && !obraGrisReady ? " La lista de constructoras aún no está cargada." :
              pending ? " El cambio a Obra gris se guarda al elegir el metraje." : ""}
          </p>
        )}
      </div>
      {typesReady && type === "obra_gris" && unit && (
        <div className="form-block">
          <BuilderPlan compact unit={unit} projectName={builderProjects.find(p => p.id === shown.builderProjectId)?.name} />
        </div>
      )}
      <section className="form-block">
        <h3 className="form-subtitle"><CalendarBlankIcon size={21} aria-hidden /> Visita y ejecución</h3>
        <div className="form-grid">
          {field("date")}
          {field("executionDate")}
        </div>
        <p id={id("executionDate") + "-help"} className="form-help">
          La fecha de ejecución define las tarifas. Puedes añadirla al cotizar.
        </p>
      </section>
    </>
  );
}

export function CreateProjectModal({ onClose, onSubmit }: {
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [values, setValues] = useState<Values>(() => ({
    name: "", client: "", city: "", date: localDate(), executionDate: "",
  }));
  const [submitted, setSubmitted] = useState(false);

  function create(event: FormEvent<HTMLFormElement>) {
    const errors = issues(values);
    if (!errors.length) return onSubmit(event);
    event.preventDefault();
    setSubmitted(true);
    requestAnimationFrame(() => {
      document.getElementById(errors.length > 1 ? "project-errors" : "new-project-" + errors[0])?.focus();
    });
  }

  return (
    <Dialog className="form-dialog form-dialog-project" titleId="create-title" onClose={onClose}>
      <form onSubmit={create} noValidate className="form-editor">
        <FormHeading context="Proyectos" detail="Nuevo" id="create-title" title="Crear proyecto" onClose={onClose} />
        <div className="form-body">
          <ProjectFields creating submitted={submitted} values={values}
            onChange={(key, value) => setValues(current => ({ ...current, [key]: value }))} />
        </div>
        <footer className="form-footer">
          <p><Icon name="check" size={18} /> Se guarda solo mientras trabajas.</p>
          <div>
            <Button type="button" onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant="primary">Crear proyecto <Icon name="arrow" size={16} /></Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
