"use client";
import { useEffect, useState } from "react";
import { getSupabase } from "./supabase";

export type Builder = { id: string; name: string };
export type BuilderProject = { id: string; builder_id: string; name: string; city: string | null };
export type BuilderCatalog = { builders: Builder[]; projects: BuilderProject[] };

let probe: Promise<boolean> | undefined;
/** Comprueba si la base admite Obra gris con constructora (migración de constructoras). */
export async function projectTypesSupported(): Promise<boolean> {
  try {
    const client = getSupabase();
    if (!client) return false;
    const { data } = await client.auth.getSession();
    const owner = data.session?.user.id;
    if (!owner) return false;
    // El esquema es común a todas las cuentas: basta una comprobación con sesión.
    // Misma forma que las lecturas de borradores, siempre acotada al propietario.
    probe ??= Promise.resolve(client.from("projects").select("project_type,builder_project_id").eq("owner_id", owner).limit(1))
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

let catalog: Promise<BuilderCatalog | null> | undefined;
async function loadBuilders(): Promise<BuilderCatalog | null> {
  const client = getSupabase();
  if (!client) return null;
  const [builders, projects] = await Promise.all([
    client.from("builders").select("id,name").order("name"),
    client.from("builder_projects").select("id,builder_id,name,city").order("name"),
  ]);
  if (builders.error || projects.error) return null;
  return { builders: builders.data as Builder[], projects: projects.data as BuilderProject[] };
}

/** Constructoras y proyectos activos; null mientras carga o si no se pudieron leer. */
export function useBuilders(enabled: boolean) {
  const [value, setValue] = useState<BuilderCatalog | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    catalog ??= loadBuilders().catch(() => null);
    void catalog.then(result => {
      if (!result) catalog = undefined;
      if (active) { setValue(result); setFailed(!result); }
    });
    return () => { active = false; };
  }, [enabled]);
  return { catalog: value, failed };
}
