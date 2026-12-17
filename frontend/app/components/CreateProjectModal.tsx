"use client";

import { useState, type FormEvent } from "react";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { localDate } from "../lib/drafts";
import { cities, type Project } from "../lib/types";
import { DEFAULT_PROJECT_TYPE, projectTypes } from "../../../backend/src/project-scope";
import { useProjectTypes } from "../lib/useProjectTypes";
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
  projectType: ["Tipo de proyecto", ""],
} as const;
type Field = keyof typeof fields;
type Values = Pick<Project, Field>;

function issues(values: Values) {
  return (Object.keys(fields) as Field[]).filter(key => fields[key][1] && !values[key]?.trim());
}

export function ProjectFields({ values, onChange, creating = false, submitted = false }: {
  values: Values;
  onChange: (key: Field, value: string) => void;
  creating?: boolean;
  submitted?: boolean;
}) {
  const errors = issues(values);
  const typesReady = useProjectTypes(!!values.projectType);
  const id = (key: Field) => (creating ? "new" : "edit") + "-project-" + key;

  function field(key: Field, wide = false) {
    const [label, message] = fields[key];
    const required = !!message;
    const invalid = errors.includes(key) && (!creating || submitted);
    const attrs = {
      id: id(key), name: key, required, value: values[key] ?? "",
      "aria-invalid": invalid,
      "aria-describedby": invalid ? id(key) + "-error" : !required ? id(key) + "-help" : undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange(key, e.target.value),
    };
    return (
      <div className={wide ? "form-field col-span-full" : "form-field"}>
        <label htmlFor={attrs.id}>
          {label}
          {required ? <span aria-hidden className="form-required" /> : <span className="form-optional"> (opcional)</span>}
        </label>
        {key === "projectType" ? (
          <select {...attrs} value={values.projectType || DEFAULT_PROJECT_TYPE}>
            {projectTypes.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}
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
      </div>
      {typesReady && (
        <p id={id("projectType") + "-help"} className="form-help">
          Remodelación conserva el recorrido actual por espacio. Proyecto inmobiliario se centra en pisos, muros, pintura y cielo raso.
        </p>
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
        <FormHeading context="Proyectos" detail="Borrador" id="create-title" title="Crear proyecto" onClose={onClose} />
        <div className="form-body">
          <ProjectFields creating submitted={submitted} values={values}
            onChange={(key, value) => setValues(current => ({ ...current, [key]: value }))} />
        </div>
        <footer className="form-footer">
          <p><Icon name="clock" size={18} /> El borrador se guarda primero en este dispositivo.</p>
          <div>
            <Button type="button" onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant="primary">Crear proyecto <Icon name="arrow" size={16} /></Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
