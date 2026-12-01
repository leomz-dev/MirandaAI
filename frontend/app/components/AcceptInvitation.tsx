"use client";

import { useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { BrandLogo } from "./BrandLogo";

export function AcceptInvitation({ fragment }: { fragment: URLSearchParams }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activated, setActivated] = useState(false);
  const [verified, setVerified] = useState<SupabaseClient | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password"));
    if (password !== data.get("confirm")) {
      setError("Las contraseñas no coinciden.");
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
      {activated ? <h2>Cuenta activada</h2> : <form className="grid gap-4" onSubmit={submit}>
        <h2>Activa tu cuenta</h2>
        <label>Nueva contraseña<input className="block w-full" name="password" type="password" minLength={8} required autoComplete="new-password" /></label>
        <label>Confirma la contraseña<input className="block w-full" name="confirm" type="password" minLength={8} required autoComplete="new-password" /></label>
        <p className="text-sm">Usa al menos 8 caracteres.</p>
        <button type="submit" disabled={busy} className="p-3">{busy ? "Activando…" : "Activar cuenta"}</button>
        {error && <p role="alert">{error}</p>}
      </form>}
      {!busy && <button type="button" className="mt-5 inline-block underline" onClick={() => window.location.replace("/")}>
        Ir al inicio de sesión
      </button>}
    </section>
  </main>;
}
