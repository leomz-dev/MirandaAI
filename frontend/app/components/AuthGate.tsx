'use client';
import { useEffect, useState, type ReactNode, type FormEvent } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { NewPasswordFields, PasswordField } from './PasswordField';
import { EmailField } from './FormUI';
import { Button } from './Button';
import { Icon } from './Icon';
import { BrandLogo } from './BrandLogo';
import { AcceptInvitation } from './AcceptInvitation';
import { getSupabase } from '../lib/supabase';

export function AuthGate({ children }: { children: (client: SupabaseClient, user: User) => ReactNode }) {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [invitation, setInvitation] = useState<URLSearchParams | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [message, setMessage] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    let unsubscribe = () => {};
    try {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      if (fragment.has('invite') || fragment.get('type') === 'invite') {
        setInvitation(fragment);
        return;
      }
      if (fragment.get('error_code') === 'otp_expired') {
        setMessage('El enlace ha vencido o ya se usó. Solicita uno nuevo.');
      }
      const c = getSupabase(); setClient(c);
      if (!c) { setReady(true); return; }
      const { data } = c.auth.onAuthStateChange((event, session) => {
        if (!alive) return;
        // The recovery link signs the user in with a recovery session; force a new password first.
        if (event === 'PASSWORD_RECOVERY') setRecovery(true);
        setUser(session?.user ?? null);
        setReady(true);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch { setMessage('Pide al administrador que revise la configuración de acceso.'); setReady(true); }
    return () => { alive = false; unsubscribe(); };
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!client || busy) return;
    const form = new FormData(e.currentTarget); setBusy(true); setMessage('');
    try {
      const { error } = await client.auth.signInWithPassword({ email: String(form.get('email')), password: String(form.get('password')) });
      if (error) setMessage(error.code === 'invalid_credentials' ? 'Revisa tu correo y tu contraseña.' : 'No pudimos iniciar sesión. Inténtalo de nuevo.');
    } catch { setMessage('Revisa tu conexión e inténtalo de nuevo.'); }
    finally { setBusy(false); }
  }
  async function requestReset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!client || busy) return;
    const form = new FormData(e.currentTarget); setBusy(true); setMessage('');
    try {
      const { error } = await client.auth.resetPasswordForEmail(String(form.get('email')), { redirectTo: window.location.origin });
      setMessage(error
        ? 'No se pudo enviar el enlace. Revisa el correo e inténtalo de nuevo.'
        : 'Si tienes una cuenta con ese correo, recibirás un enlace para cambiar tu contraseña.');
    } catch { setMessage('Revisa tu conexión e inténtalo de nuevo.'); }
    finally { setBusy(false); }
  }
  async function setNewPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!client || busy) return;
    const form = new FormData(e.currentTarget);
    const password = String(form.get('password'));
    if (password.length < 8) { setMessage('Usa una contraseña de al menos 8 caracteres.'); return; }
    if (password !== String(form.get('confirm'))) {
      setMessage('');
      setMismatch(true);
      e.currentTarget.querySelector<HTMLInputElement>('[name=confirm]')?.focus();
      return;
    }
    setBusy(true); setMessage('');
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) { setMessage('No se pudo actualizar la contraseña. Solicita un enlace nuevo.'); return; }
      await client.auth.signOut({ scope: 'local' });
      setRecovery(false); setForgot(false);
      setMessage('Ya puedes iniciar sesión con tu nueva contraseña.');
    } catch { setMessage('Revisa tu conexión e inténtalo de nuevo.'); }
    finally { setBusy(false); }
  }
  if (invitation) return <AcceptInvitation fragment={invitation} />;
  if (client && user && !recovery) return <>{children(client, user)}</>;
  const title = recovery ? 'Crea una contraseña' : forgot ? 'Restablecer contraseña' : 'Cotizador de proyectos';
  const action = recovery ? 'Guardar contraseña' : forgot ? 'Enviar enlace' : 'Iniciar sesión';
  const pending = recovery ? 'Guardando…' : forgot ? 'Enviando…' : 'Ingresando…';
  return (
    <main className="studio-access">
      <div className="studio-access-art" aria-hidden="true" />
      <section className="studio-access-panel">
        <h1><BrandLogo /></h1>
        {!ready ? <p>Cargando sesión…</p> : !client ? (
          <p>El inicio de sesión está fuera de servicio. Contacta al administrador del cotizador.</p>
        ) : (
          <form className="form-stack" onSubmit={recovery ? setNewPassword : forgot ? requestReset : login}>
            <div>
              <h2>{title}</h2>
              {forgot && !recovery && <p>Te enviaremos un enlace para cambiar tu contraseña.</p>}
            </div>
            {recovery ? (
              <NewPasswordFields mismatch={mismatch} clear={() => setMismatch(false)} />
            ) : (
              <>
                <EmailField label="Correo" name="email" autoComplete="username" />
                {!forgot && <PasswordField label="Contraseña" current />}
              </>
            )}
            {message && <p className="access-message" role="alert">{message}</p>}
            <Button variant="primary" type="submit" disabled={busy}>
              {busy ? pending : action} {!busy && <Icon name="arrow" size={18} />}
            </Button>
            {!recovery && (
              <button type="button" className="access-link" disabled={busy}
                onClick={() => { setForgot(!forgot); setMessage(''); }}>
                {forgot ? 'Volver al inicio de sesión' : '¿Olvidaste tu contraseña?'}
              </button>
            )}
          </form>
        )}
      </section>
    </main>
  );
}
