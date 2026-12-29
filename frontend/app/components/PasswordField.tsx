"use client";

import { useId, useState } from "react";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";

export function PasswordField({ label, name, confirm = false, current = false, error, onChange }: {
  label: string;
  /** Para pedir la actual junto a la nueva. */
  name?: string;
  confirm?: boolean;
  current?: boolean;
  error?: string;
  onChange?: () => void;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const hint = error || (!current && !confirm ? "Usa al menos 8 caracteres." : "");
  const Eye = visible ? EyeSlashIcon : EyeIcon;
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <div className="form-password">
        <input id={id} required name={name ?? (confirm ? "confirm" : "password")} type={visible ? "text" : "password"}
          minLength={current ? undefined : 8} autoComplete={current ? "current-password" : "new-password"}
          aria-invalid={!!error} aria-describedby={hint ? id + "-hint" : undefined}
          onChange={onChange} />
        <button type="button" aria-controls={id} aria-label={`${visible ? "Ocultar" : "Mostrar"} ${name ? label.toLowerCase() : confirm ? "confirmación" : "contraseña"}`}
          onClick={() => setVisible(value => !value)}>
          <Eye size={20} aria-hidden />
        </button>
      </div>
      {hint && <span id={id + "-hint"} className={error ? "form-error" : "form-help"} role={error ? "alert" : undefined}>{hint}</span>}
    </div>
  );
}

export function NewPasswordFields({ mismatch, clear }: { mismatch: boolean; clear: () => void }) {
  return (
    <>
      <PasswordField label="Nueva contraseña" onChange={clear} />
      <PasswordField label="Confirma la contraseña" confirm onChange={clear}
        error={mismatch ? "Las contraseñas no coinciden." : undefined} />
    </>
  );
}
