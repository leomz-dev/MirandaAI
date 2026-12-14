"use client";

import { useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NewPasswordFields } from "./PasswordField";
import { Button } from "./Button";
import { BrandLogo } from "./BrandLogo";

export function AcceptInvitation({ fragment }: { fragment: URLSearchParams }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [activated, setActivated] = useState(false);
  const [verified, setVerified] = useState<SupabaseClient | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password"));
    if (password !== data.get("confirm")) {
      setError("");
      setMismatch(true);
      event.currentTarget.querySelector<HTMLInputElement>("[name=confirm]")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      // Isolate activation from any previous account signed in on this device.
      const client = verified ?? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "miranda-activation" },
        });
      if (!verified) {
        const token = fragment.get("invite");
        const result = token
          ? await client.auth.verifyOtp({ token_hash: token, type: "invite" })
          : await client.auth.setSession({
              access_token: fragment.get("access_token") ?? "",
              refresh_token: fragment.get("refresh_token") ?? "",
            });
        if (result.error || !result.data.session) {
          setError("El enlace no es válido o ha vencido. Pide al administrador una nueva invitación.");
          return;
        }
        window.history.replaceState(window.history.state, "", "/");
        setVerified(client);
      }
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) {
        setError("No se pudo guardar la contraseña. Prueba con una contraseña más segura o usa la recuperación de acceso.");
        return;
      }
      setActivated(true);
      await client.auth.signOut({ scope: "local" });
    } catch {
      setError("Revisa la conexión y vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="studio-access">
    <div className="studio-access-art" aria-hidden="true" />
    <section className="studio-access-panel">
      <h1><BrandLogo /></h1>
      {activated ? <h2>Cuenta activada</h2> : <form className="form-stack" onSubmit={submit}>
        <h2>Activa tu cuenta</h2>
        <NewPasswordFields mismatch={mismatch} clear={() => setMismatch(false)} />
        {error && <p className="access-message" role="alert">{error}</p>}
        <Button variant="primary" type="submit" disabled={busy}>{busy ? "Activando…" : "Activar cuenta"}</Button>
      </form>}
      {!busy && <button type="button" className="access-link mt-4" onClick={() => window.location.replace("/")}>
        Ir al inicio de sesión
      </button>}
    </section>
  </main>;
}
