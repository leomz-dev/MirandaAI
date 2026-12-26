import type { Project, Visit } from './types.ts';

export type Row = Record<string, unknown>;
export interface DraftApi {
  list(table: string, projectId?: string | string[], offset?: number): Promise<Row[]>;
  create(table: string, row: Row): Promise<Row>;
  save(rpc: string, args: Row): Promise<{ status: string; record?: Row }>;
}
export class DraftError extends Error {
  status: string;
  id?: string;
  constructor(status: string, id?: string) { super(status); this.status = status; this.id = id; }
}
// project_type solo viaja cuando el proyecto ya lo conoce, para no exigir la columna en bases sin migrar.
// Obra gris añade la constructora, su proyecto y el metraje; Remodelación los deja vacíos.
const scopePayload = (p: Project): Row => !p.projectType ? {} : p.projectType === 'obra_gris'
  ? { project_type: p.projectType, builder_id: p.builderId || null, builder_project_id: p.builderProjectId || null, builder_unit_id: p.builderUnitId || null }
  : { project_type: p.projectType, ...(p.builderId !== undefined ? { builder_id: null, builder_project_id: null, builder_unit_id: null } : {}) };
export const projectPayload = (p: Project): Row => ({ name: p.name, client: p.client, city: p.city, base_date: p.date, execution_date: p.executionDate || null, ...scopePayload(p) });
export const visitPayload = (v: Visit): Row => ({ name: v.name, space: v.space, width: v.width, length: v.length, wall_height: v.wallHeight, plumbing: v.plumbing, floor: v.floor, lighting: v.lighting, photo_name: v.photoName });
export const samePayload = (a: Row, b: Row) => Object.keys(a).every(k => (a[k] ?? '') === (b[k] ?? ''));
export const validPhotoName = (name: string) => !(/[\\/\u0000-\u001f\u007f]/u.test(name) || ['.', '..'].includes(name) || new TextEncoder().encode(name).length > 255);
export const localDate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const str = (r: Row, k: string) => String(r[k] ?? '');
export const readVisit = (r: Row): Visit => ({ id: str(r, 'id'), revision: Number(r.revision), name: str(r, 'name'), space: str(r, 'space'), width: str(r, 'width'), length: str(r, 'length'), wallHeight: str(r, 'wall_height'), plumbing: str(r, 'plumbing'), floor: str(r, 'floor'), lighting: str(r, 'lighting'), photoName: str(r, 'photo_name'), dirty: false });
export const readProject = (r: Row, visits: Visit[] = []): Project => ({ id: str(r, 'id'), revision: Number(r.revision), name: str(r, 'name'), client: str(r, 'client'), city: str(r, 'city'), date: str(r, 'base_date'), executionDate: str(r, 'execution_date'), ...(typeof r.project_type === 'string' ? { projectType: r.project_type } : {}), ...('builder_id' in r ? { builderId: str(r, 'builder_id'), builderProjectId: str(r, 'builder_project_id'), builderUnitId: str(r, 'builder_unit_id') } : {}), updatedAt: str(r, 'updated_at'), visits, dirty: false });
export const PROJECT_PAGE_SIZE = 25;
export async function listDrafts(api: DraftApi, offset = 0): Promise<Project[]> {
  const rows = await api.list('projects', undefined, offset);
  if (!rows.length) return [];
  const visits = await api.list('project_visits', rows.map(r => String(r.id)));
  return rows.map(r => readProject(r, visits.filter(v => v.project_id === r.id).map(readVisit)));
}
export function mergePage(local: Project[], page: Project[]) {
  const ids = new Set(page.map(p => p.id));
  return [...reconcile(local.filter(p => ids.has(p.id)), page), ...local.filter(p => !ids.has(p.id))];
}
// Preserve pending edits, including their original expected revision, during refresh.
export function reconcile(local: Project[], remote: Project[]): Project[] {
  const result = remote.map(p => {
    const old = local.find(l => l.id === p.id);
    if (!old) return p;
    const visits = p.visits.map(v => {
      const local=old.visits.find(l=>l.id===v.id);
      if(local&&(local.dirty||!local.revision))return local;
      return local&&samePayload(visitPayload(local),visitPayload(v))?{...v,localEditedAt:local.localEditedAt}:v;
    });
    visits.push(...old.visits.filter(v => !p.visits.some(r => r.id === v.id) && (v.dirty || !v.revision)));
    return { ...(old.dirty || !old.revision ? old : {...p,localEditedAt:samePayload(projectPayload(old),projectPayload(p))?old.localEditedAt:undefined}), visits };
  });
  result.push(...local.filter(p => !remote.some(r => r.id === p.id) && (p.dirty || !p.revision || p.visits.some(v => v.dirty || !v.revision))));
  return result;
}
// Checkpoint before every INSERT and after every success. A lost response retries the
// original creation snapshot even if the user has since edited the draft.
export async function saveDrafts(api: DraftApi, input: Project[], checkpoint: (p: Project[]) => void): Promise<Project[]> {
  const projects = structuredClone(input);
  async function persist(entity: Project | Visit, payload: Row, table: string, rpc: string, idArg: string, extra: Row = {}) {
    if (!entity.revision) {
      entity.creation ??= { id: entity.id, ...extra, ...payload };
      checkpoint(structuredClone(projects));
      const row = await api.create(table, entity.creation);
      if (!samePayload(entity.creation, row)) throw new DraftError('IDEMPOTENCY_KEY_REUSED', entity.id);
      entity.revision = Number(row.revision);
      delete entity.creation;
      entity.dirty = true;
      checkpoint(structuredClone(projects));
    }
    if (!entity.dirty) return;
    const args: Row = { [idArg]: entity.id, p_expected_revision: entity.revision };
    Object.entries(payload).forEach(([k, v]) => { args[`p_${k}`] = v; });
    const result = await api.save(rpc, args);
    if (!['updated', 'replayed'].includes(result.status) || !result.record) throw new DraftError(result.status, entity.id);
    entity.revision = Number(result.record.revision);
    entity.dirty = false;
    checkpoint(structuredClone(projects));
  }
  for (const p of projects) {
    if (!p.name.trim() || !p.client.trim() || !p.city.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new DraftError('validation_error', p.id);
    await persist(p, projectPayload(p), 'projects', 'save_project_draft', 'p_project_id');
    for (const v of p.visits) {
      if (!v.name.trim() || !validPhotoName(v.photoName)) throw new DraftError('validation_error', v.id);
      await persist(v, visitPayload(v), 'project_visits', 'save_project_visit_draft', 'p_visit_id', { project_id: p.id });
    }
  }
  return projects;
}

export function parseDrafts(raw: string): Project[] {
  const value: unknown = JSON.parse(raw);
  const strings = (v: Record<string, unknown>, keys: string[]) => keys.every(k => typeof v[k] === 'string');
  if (!Array.isArray(value) || !value.every(p => p && typeof p === 'object' && strings(p, ['id','name','client','city','date','updatedAt']) && Array.isArray(p.visits) && p.visits.every((v: Record<string, unknown>) => v && typeof v === 'object' && strings(v, ['id','name','space','width','length','wallHeight','plumbing','floor','lighting','photoName'])))) throw new Error('INVALID_LOCAL_BACKUP');
  return value as Project[];
}

export function dataErrorStatus(code?: string, httpStatus?: number): string {
  if (httpStatus === 401 || code === 'PGRST301') return 'unauthenticated';
  if (['PGRST205','PGRST202','PGRST204','42703'].includes(code ?? '')) return 'schema_not_ready';
  if (code === '42501') return 'not_found';
  if (code?.startsWith('22') || code?.startsWith('23')) return 'validation_error';
  // Sin respuesta del servidor. Un fallo del servicio también se reintenta, pero no es falta de conexión.
  if (!code && !httpStatus) return 'offline';
  return 'network_or_schema_error';
}
