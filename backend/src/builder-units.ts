import { AdminError } from './admin.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { uuid } from './domain.ts';
import { planImage } from './image-processing.ts';
import { stagedUploads } from './staged-upload.ts';

/** En revisión solo lo ven los administradores; retirado ya no se ofrece, pero lo conservan los proyectos que lo usan. */
export type BuilderUnitState = 'review' | 'published' | 'retired';
/** Metraje de un proyecto de constructora, como lo ve quien lo administra. */
export type ManagedUnit = {
  id: string; version: string; state: BuilderUnitState;
  builder: string; project: string; project_id: string; area_m2: number;
  plan_path: string | null; plan_label: string | null;
  /** Zonas marcadas sobre el plano actual. */
  zones: number;
  /** Proyectos de clientes que lo usan. */
  projects: number;
  /** Ciudades con algún precio sin vencer para este metraje. */
  priced_cities: string[];
};
export type UnitDetails = { builder: string; project: string; area_m2: number; plan_label: string | null };

const PLANS = 'builder-plans';
const text = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';

/** Deja la ficha como se guarda, o nulo si no vale. */
export function unitDetails(value: unknown): UnitDetails | null {
  const d = (value ?? {}) as Record<string, unknown>;
  const builder = text(d.builder), project = text(d.project), plan_label = text(d.plan_label) || null, area_m2 = d.area_m2;
  if (!builder || builder.length > 160 || !project || project.length > 160 || (plan_label?.length ?? 0) > 160) return null;
  if (typeof area_m2 !== 'number' || !(area_m2 > 0) || area_m2 >= 1000 || Number(area_m2.toFixed(2)) !== area_m2) return null;
  return { builder, project, area_m2, plan_label };
}

const refusals: Record<string, [number, string]> = {
  forbidden: [403, 'ADMIN_REQUIRED'], not_found: [404, 'BUILDER_UNIT_NOT_FOUND'], version_conflict: [409, 'BUILDER_UNIT_CONFLICT'],
  unit_exists: [409, 'BUILDER_UNIT_EXISTS'], name_exists: [409, 'BUILDER_NAME_EXISTS'], area_in_use: [409, 'BUILDER_AREA_IN_USE'],
  builder_in_use: [409, 'BUILDER_IN_USE'],
  not_ready: [409, 'BUILDER_UNIT_NOT_READY'], invalid_unit: [400, 'INVALID_BUILDER_UNIT'],
};

export function builderUnitService(origin: string, secret: string, allowedOrigin?: string) {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) throw new AdminError(503, 'ADMIN_NOT_CONFIGURED');
  const send = (path: string, init: RequestInit = {}) => fetch(origin + path, {
    cache: 'no-store', signal: AbortSignal.timeout(20000), ...init, headers: { apikey: secret, ...init.headers },
  });
  const invalid = () => new AdminError(400, 'INVALID_BUILDER_UNIT');
  const badPlan = () => new AdminError(400, 'INVALID_PLAN_IMAGE');
  const unavailable = () => new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
  const uploads = stagedUploads(origin, 'plans', send, badPlan, unavailable);

  async function call(action: string, input: object) {
    const r = await send(`/rest/v1/rpc/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    if (!r.ok) throw unavailable();
    const { status, ...result } = await r.json();
    if (status !== 'ok') throw new AdminError(...refusals[status] ?? [503, 'ADMIN_BACKEND_UNAVAILABLE']);
    return result;
  }

  /** Pasa el plano subido, limpio y en WebP, al espacio privado que lee el equipo. */
  async function keepPlan(actor: string, key: unknown) {
    const path = `${uploads.idOf(actor, key)}.webp`;
    const bytes = await uploads.read(actor, key);
    if (!bytes) {
      // Si la primera respuesta se perdió, el plano ya está guardado y la subida se borró.
      if ((await send(`/storage/v1/object/authenticated/${PLANS}/${path}`, { method: 'HEAD' })).ok) return path;
      throw badPlan();
    }
    const image = await planImage(bytes).catch(() => { throw badPlan(); });
    const stored = await send(`/storage/v1/object/${PLANS}/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'image/webp', 'x-upsert': 'true' }, body: new Uint8Array(image),
    });
    if (!stored.ok) throw unavailable();
    return path;
  }

  return {
    async list(actor: string): Promise<{ units: ManagedUnit[] }> {
      if (!uuid(actor)) throw invalid();
      return call('get_builder_units', { p_actor_id: actor });
    },
    upload: (actor: string, input: unknown) => uploads.prepare(actor, input),
    /**
     * Con `id` corrige la ficha; sin él crea un metraje en revisión. `request_id` evita crearlo dos veces al reintentar.
     * Al corregir, `change_builder` pasa el proyecto a esa constructora; sin él, lo que cambia es el nombre de la suya.
     */
    async save(actor: string, input: unknown): Promise<{ unit: ManagedUnit }> {
      const { id, request_id, expected_version, plan_key, change_builder, ...rest } = (input ?? {}) as Record<string, unknown>;
      const details = unitDetails(rest);
      if (!uuid(actor) || !details) throw invalid();
      if (id === undefined ? !uuid(request_id) : !uuid(id) || typeof expected_version !== 'string') throw invalid();
      const plan = plan_key === undefined || plan_key === null ? null : await keepPlan(actor, plan_key);
      const saved = await call(id === undefined ? 'create_builder_unit' : 'update_builder_unit', {
        p_actor_id: actor, ...(id === undefined ? { p_request_id: request_id } : { p_unit_id: id, p_expected_version: expected_version }),
        p_builder: details.builder, p_project: details.project, p_area_m2: details.area_m2, p_plan_path: plan, p_plan_label: details.plan_label,
        ...(id !== undefined && change_builder === true ? { p_change_builder: true } : {}),
      });
      if (plan) await uploads.discard(plan_key);
      return saved;
    },
    /** Publicar, retirar o eliminar un borrador (`unit` llega nulo al eliminarlo). */
    async setState(actor: string, id: unknown, action: unknown): Promise<{ unit: ManagedUnit | null }> {
      if (!uuid(actor) || !uuid(id) || !['publish', 'retire', 'discard'].includes(String(action))) throw invalid();
      return call('set_builder_unit_state', { p_actor_id: actor, p_unit_id: id, p_action: action });
    },
  };
}
