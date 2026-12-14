"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { Icon } from "./Icon";

type HeadingProps = {
  context: ReactNode;
  detail: string;
  id: string;
  title: string;
  children?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  busy?: boolean;
};

export function FormHeading({ context, detail, id, title, children, onClose, closeLabel = "Cerrar", busy }: HeadingProps) {
  return (
    <header className="form-heading">
      <div>
        <p>{context}<span aria-hidden="true">/</span><strong>{detail}</strong></p>
        <h2 id={id} tabIndex={-1}>{title}</h2>
      </div>
      {children}
      {onClose && (
        <button type="button" aria-label={closeLabel} disabled={busy} onClick={onClose}>
          <Icon name="close" size={22} />
        </button>
      )}
    </header>
  );
}

export function EmailField({ label, onChange, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  const [issue, setIssue] = useState("");
  function validate(input: HTMLInputElement) {
    setIssue(input.validity.valueMissing ? "Escribe tu correo electrónico." :
      input.validity.typeMismatch ? "Usa un correo válido, por ejemplo nombre@empresa.com." : "");
  }

  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <input required type="email" id={id} placeholder="nombre@empresa.com"
        aria-invalid={!!issue} aria-describedby={issue ? id + "-error" : undefined}
        onInvalid={e => validate(e.currentTarget)}
        onBlur={e => { if (e.target.value) validate(e.target); }}
        onChange={e => {
          if (issue) validate(e.target);
          onChange?.(e);
        }}
        {...props} />
      {issue && <span id={id + "-error"} role="alert" className="form-error">{issue}</span>}
    </div>
  );
}

export function SearchField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="form-field form-search">
      {label}
      <span>
        <Icon name="search" size={19} />
        <input type="search" {...props} />
      </span>
    </label>
  );
}

export function PhotoInput({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint: string }) {
  return (
    <label className="form-upload">
      <UploadSimpleIcon size={25} aria-hidden />
      <span>{label}<small>{hint}</small></span>
      <input type="file" aria-label={label} accept="image/jpeg,image/png" {...props} />
    </label>
  );
}
