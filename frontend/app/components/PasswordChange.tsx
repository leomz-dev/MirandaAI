"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkPassword } from "../lib/supabase";
import { Button } from "./Button";
import { NewPasswordFields, PasswordField } from "./PasswordField";
import styles from "../pages/account.module.css";

const CONNECTION = "Revisa tu conexión e inténtalo de nuevo.";
const problems: Record<string, string> = {
  same_password: "La nueva contraseña debe ser distinta de la actual.",
  weak_password: "Esa contraseña es fácil de adivinar. Prueba con una más larga o combina letras, números y símbolos.",
  over_request_rate_limit: "Hiciste muchos intentos seguidos. Espera unos minutos y vuelve a probar.",
  reauthentication_needed: "Por seguridad, cierra sesión, vuelve a entrar y cambia la contraseña enseguida.",
};

export function PasswordChange({ client, email }: { client: SupabaseClient; email: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Al abrir se empieza por la contraseña actual; al cerrar, el foco vuelve al botón.
  useEffect(() => {
    if (open) form.current?.querySelector<HTMLInputElement>("[name=current]")?.focus();
    else if (wasOpen.current) trigger.current?.focus();
    wasOpen.current = open;
  }, [open]);

  function toggle(next: boolean) {
    setOpen(next);
    setMismatch(false);
    setWrong(false);
    setError("");
    setDone(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => form.current?.querySelector<HTMLInputElement>(`[name=${name}]`);
    const current = String(data.get("current"));
    const password = String(data.get("password"));
    setError("");
    if (password !== data.get("confirm")) {
      setMismatch(true);
      field("confirm")?.focus();
      return;
    }
    setBusy(true);
    try {
      // Una sesión abierta no basta: quien tenga el equipo en la mano podría quedarse con la cuenta.
      const code = await checkPassword(email, current);
      if (code === "invalid_credentials") {
        setWrong(true);
        field("current")?.focus();
        return;
      }
      if (code) {
        setError(problems[code] ?? CONNECTION);
        return;
      }
      const { error: failure } = await client.auth.updateUser({ password, current_password: current });
      if (failure) {
        setError(problems[failure.code ?? ""] ?? (failure.status ? "No se pudo cambiar la contraseña. Inténtalo de nuevo." : CONNECTION));
        return;
      }
      toggle(false);
      setDone(true);
    } catch {
      setError(CONNECTION);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="account-password">
      <div className={styles.row}>
        <div>
          <h2 id="account-password">Contraseña</h2>
          <p role="status" className={done ? styles.done : undefined}>
            {done ? "Contraseña actualizada. Úsala la próxima vez que entres." : "Cámbiala si alguien más la conoce o la usas en otro sitio."}
          </p>
        </div>
        {!open && <button ref={trigger} type="button" className={styles.action} onClick={() => toggle(true)}>
          Cambiar contraseña
        </button>}
      </div>
      {open && (
        <form ref={form} className={`form-stack ${styles.password}`} onSubmit={submit}>
          {/* Para que el gestor de contraseñas sepa qué cuenta actualizar. */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <PasswordField label="Contraseña actual" name="current" current onChange={() => setWrong(false)}
            error={wrong ? "Esa no es tu contraseña actual." : undefined} />
          <NewPasswordFields mismatch={mismatch} clear={() => setMismatch(false)} />
          {error && <p role="alert" className={styles.alert}>{error}</p>}
          <div className={styles.buttons}>
            <Button variant="primary" type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar contraseña"}</Button>
            <Button disabled={busy} type="button" onClick={() => toggle(false)}>Cancelar</Button>
          </div>
        </form>
      )}
    </section>
  );
}
