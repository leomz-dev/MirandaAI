"use client";
import { useEffect, useState } from "react";
import type { PlanView } from "./plan-views";
import { getSupabase } from "./supabase";

export type Builder = { id: string; name: string };
export type BuilderProject = { id: string; builder_id: string; name: string; city: string | null; plan_group: number | null };
/** Metraje disponible de un proyecto de constructora, con su plano oficial si existe. */
export type BuilderUnit = { id: string; builder_project_id: string; area_m2: number; plan_path: string | null; plan_label: string | null;
  /** En falso: retirado, o en revisión para un administrador. No se ofrece al crear un proyecto. */
  active?: boolean };
export type BuilderCatalog = { builders: Builder[]; projects: BuilderProject[]; units: BuilderUnit[] };

let probe: Promise<boolean> | undefined;
/** Comprueba si la base admite Obra gris con constructora y metraje (migración de metrajes). */
export async function projectTypesSupported(): Promise<boolean> {
  try {
    const client = getSupabase();
    if (!client) return false;
    const { data } = await client.auth.getSession();
    const owner = data.session?.user.id;
    if (!owner) return false;
    // El esquema es común a todas las cuentas: basta una comprobación con sesión.
    // Misma forma que las lecturas de borradores, siempre acotada al propietario.
    probe ??= Promise.resolve(client.from("projects").select("project_type,builder_project_id,builder_unit_id").eq("owner_id", owner).limit(1))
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

let catalog: { at: number; request: Promise<BuilderCatalog | null> } | undefined;
/** Un administrador puede publicar mientras el resto del equipo trabaja: la lista se vuelve a leer a los pocos minutos. */
const CATALOG_MS = 5 * 60 * 1000;
async function loadBuilders(): Promise<BuilderCatalog | null> {
  const client = getSupabase();
  if (!client) return null;
  const [builders, projects, units] = await Promise.all([
    client.from("builders").select("id,name").order("name"),
    client.from("builder_projects").select("id,builder_id,name,city,plan_group").order("name"),
    client.from("builder_project_units").select("id,builder_project_id,area_m2,plan_path,plan_label,active").order("area_m2"),
  ]);
  if (builders.error || projects.error || units.error) return null;
  return {
    builders: builders.data as Builder[],
    projects: projects.data as BuilderProject[],
    units: (units.data as BuilderUnit[]).map(u => ({ ...u, area_m2: Number(u.area_m2) })),
  };
}

/** Metraje en texto: 52 m², 55,5 m². */
export const areaLabel = (area: number) => `${area.toLocaleString("es-CO", { maximumFractionDigits: 2 })} m²`;

const planUrls = new Map<string, Promise<string | null>>();
/** Enlace firmado y temporal al plano oficial guardado en el bucket privado builder-plans. */
export function usePlanUrl(path: string | null | undefined) {
  const [result, setResult] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let active = true;
    let request = planUrls.get(path);
    if (!request) {
      const client = getSupabase();
      request = !client ? Promise.resolve(null) : client.storage.from("builder-plans").createSignedUrl(path, 3600)
        .then(({ data, error }) => (error ? null : data?.signedUrl ?? null), () => null);
      planUrls.set(path, request);
      // El enlace caduca a la hora: se vuelve a pedir pasados 50 minutos.
      setTimeout(() => planUrls.delete(path), 50 * 60 * 1000);
    }
    void request.then(url => {
      if (!url) planUrls.delete(path);
      if (active) setResult({ path, url });
    });
    return () => { active = false; };
  }, [path]);
  const current = path && result?.path === path ? result : null;
  return { url: current?.url ?? null, failed: !!current && !current.url };
}

/** Constructoras, proyectos y metrajes que puede leer la persona; null mientras carga o si no se pudieron leer. */
export function useBuilders(enabled: boolean) {
  const [value, setValue] = useState<BuilderCatalog | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    if (!catalog || Date.now() - catalog.at > CATALOG_MS) catalog = { at: Date.now(), request: loadBuilders().catch(() => null) };
    const entry = catalog;
    void entry.request.then(result => {
      if (!result && catalog === entry) catalog = undefined;
      if (active) { setValue(result); setFailed(!result); }
    });
    return () => { active = false; };
  }, [enabled]);
  return { catalog: value, failed };
}

/** Zona marcada sobre el plano: puntos relativos a la imagen (0 a 1). */
export type PlanZone = { id?: string; space: string; label: string; points: [number, number][] };

/** Zonas predefinidas del plano de un metraje; reload tras guardarlas un administrador. */
export function usePlanZones(unitId: string | null | undefined) {
  const [state, setState] = useState<{ unitId: string; zones: PlanZone[] | null; failed: boolean } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!unitId) return;
    let active = true;
    const client = getSupabase();
    const request = !client ? Promise.resolve(null) : Promise.resolve(client.from("builder_plan_zones")
      .select("id,space,label,points").eq("unit_id", unitId).order("sort"))
      .then(({ data, error }) => (error ? null : (data as PlanZone[])), () => null);
    void request.then(zones => { if (active) setState({ unitId, zones, failed: !zones }); });
    return () => { active = false; };
  }, [unitId, version]);
  const current = unitId && state?.unitId === unitId ? state : null;
  return { zones: current?.zones ?? null, failed: !!current?.failed, reload: () => setVersion(v => v + 1) };
}

type ZoneView = PlanView & { zone_label: string };
const planViews = new Map<string, { at: number; request: Promise<ZoneView[] | null> }>();
/** Los enlaces caducan a la hora: se vuelven a pedir pasados 50 minutos, aunque el equipo haya estado suspendido. */
const VIEWS_MS = 50 * 60 * 1000;
/** Vistas en obra gris de un ambiente, sacadas del plano de su metraje. Nulo mientras cargan; vacío si no hay. */
export function usePlanViews(unitId: string | null | undefined, label: string, enabled: boolean) {
  const [state, setState] = useState<{ unitId: string; views: ZoneView[] | null } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!unitId || !enabled) return;
    let active = true;
    let entry = planViews.get(unitId);
    if (!entry || Date.now() - entry.at > VIEWS_MS) {
      entry = { at: Date.now(), request: loadPlanViews(unitId).catch(() => null) };
      planViews.set(unitId, entry);
    }
    void entry.request.then(views => {
      if (!views) planViews.delete(unitId);
      if (active) setState({ unitId, views });
    });
    return () => { active = false; };
  }, [unitId, enabled, version]);
  const current = unitId && state?.unitId === unitId ? state : null;
  const same = (value: string) => value.trim().toLocaleLowerCase("es");
  return {
    views: !unitId ? [] : current?.views?.filter(v => same(v.zone_label) === same(label)) ?? null,
    failed: !!current && !current.views,
    retry: () => { setState(null); setVersion(v => v + 1); },
  };
}
async function loadPlanViews(unitId: string): Promise<ZoneView[] | null> {
  const client = getSupabase();
  if (!client) return null;
  const [units, rows] = await Promise.all([
    client.from("builder_project_units").select("id,plan_path").eq("id", unitId),
    client.from("builder_plan_views").select("id,zone_label,plan_path,storage_key,shows").eq("unit_id", unitId).order("sort"),
  ]);
  if (units.error || rows.error) return null;
  // Las vistas de un plano que ya se cambió no corresponden al apartamento.
  const plan = units.data.find(u => u.id === unitId)?.plan_path;
  const views = (rows.data as (ZoneView & { plan_path: string })[]).filter(v => v.plan_path === plan);
  if (!views.length) return [];
  const signed = await client.storage.from("builder-views").createSignedUrls(views.map(v => v.storage_key), 3600);
  if (signed.error) return null;
  const urls = new Map(signed.data.map(s => [s.path, s.signedUrl]));
  return views.map(v => ({ ...v, url: urls.get(v.storage_key) || null }));
}

/** Reemplaza todas las zonas del metraje. Solo lo admite la base para administradores. */
export async function savePlanZones(unit: { id: string; plan_path: string | null }, zones: PlanZone[]): Promise<string> {
  const client = getSupabase();
  if (!client) return "unavailable";
  const { data, error } = await client.rpc("save_plan_zones", {
    p_unit_id: unit.id,
    // Si otra persona cambió el plano mientras tanto, estas zonas quedarían corridas.
    p_plan_path: unit.plan_path,
    p_zones: zones.map(({ space, label, points }) => ({ space, label, points })),
  });
  if (error) return "unavailable";
  return typeof data?.status === "string" ? data.status : "unavailable";
}

/** Se creó, cambió o publicó un metraje en este equipo: la próxima lectura va a la base. */
export function refreshBuilders() {
  catalog = undefined;
  planViews.clear();
}
