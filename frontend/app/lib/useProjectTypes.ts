"use client";
import { useEffect, useState } from "react";
import { getSupabase } from "./supabase";

let probe: Promise<boolean> | undefined;
/** Comprueba si la base admite projects.project_type (migración 20261217110020). */
export async function projectTypesSupported(): Promise<boolean> {
  try {
    const client = getSupabase();
    if (!client) return false;
    const { data } = await client.auth.getSession();
    const owner = data.session?.user.id;
    if (!owner) return false;
    // El esquema es común a todas las cuentas: basta una comprobación con sesión.
    // Misma forma que las lecturas de borradores, siempre acotada al propietario.
    probe ??= Promise.resolve(client.from("projects").select("project_type").eq("owner_id", owner).limit(1))
      .then(({ error }) => !error, () => false);
    const supported: boolean = await probe;
    if (!supported) probe = undefined;
    return supported;
  } catch {
    return false;
  }
}

export function useProjectTypes(known: boolean) {
  const [supported, setSupported] = useState(known);
  useEffect(() => {
    if (known) return;
    let active = true;
    void projectTypesSupported().then(value => { if (active) setSupported(value); });
    return () => { active = false; };
  }, [known]);
  return known || supported;
}
