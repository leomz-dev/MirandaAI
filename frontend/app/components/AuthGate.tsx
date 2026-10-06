'use client';
import { useEffect, useState, type ReactNode, type FormEvent } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getSupabase } from '../lib/supabase';

export function AuthGate({ children }: { children: (client: SupabaseClient, user: User) => ReactNode }) {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    let unsubscribe = () => {};
    try {
      const c = getSupabase(); setClient(c);
      if (!c) { setReady(true); return; }
      const { data } = c.auth.onAuthStateChange((_event, session) => { if (alive) { setUser(session?.user ?? null); setReady(true); } });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch { setMessage('Configuración inválida: se requiere Miranda dev y una clave publicable.'); setReady(true); }
    return () => { alive = false; unsubscribe(); };
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!client || busy) return;
    const form = new FormData(e.currentTarget); setBusy(true); setMessage('');
    try {
      const { error } = await client.auth.signInWithPassword({ email: String(form.get('email')), password: String(form.get('password')) });
      if (error) setMessage('No se pudo iniciar sesión. Revisa tus datos y la conexión.');
    } catch { setMessage('No se pudo conectar con Auth. Intenta de nuevo.'); }
    finally { setBusy(false); }
  }
  if (client && user) return <>{children(client, user)}</>;
  return <main className="mx-auto my-16 max-w-md rounded-xl bg-white p-8 shadow"><h1 className="text-2xl font-bold">Miranda AI</h1>
    {!ready ? <p>Cargando sesión…</p> : !client ? <p className="mt-4">Configura NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY en .env.local para conectar el entorno de desarrollo. Consulta README.md. No se han enviado datos.</p> : <form onSubmit={login} className="mt-6 grid gap-4"><h2>Acceso de asesor</h2><label>Correo<input required name="email" type="email" autoComplete="username" className="block w-full rounded border p-2"/></label><label>Contraseña<input required name="password" type="password" autoComplete="current-password" className="block w-full rounded border p-2"/></label><button disabled={busy} className="rounded bg-amber-300 p-3">{busy ? 'Ingresando…' : 'Iniciar sesión'}</button><p className="text-sm">Usa una cuenta de pruebas existente. No se crean usuarios desde esta pantalla.</p></form>}
    <p role="alert" className="mt-4">{message}</p></main>;
}
