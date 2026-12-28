import { AdminError, adminService } from './admin.ts';
import { uuid } from './domain.ts';
import { chosenFinishes } from './project-scope.ts';
import { quotationService } from './quotations.ts';
import { roomService, type RoomSelection } from './room-configuration.ts';
import { roomChoices, type RoomChoices } from './room-progress.ts';

const PAGE_SIZE = 50;
const PROJECT_FIELDS = 'id,owner_id,name,client,city,base_date,execution_date,project_type,builder_id,builder_project_id,builder_unit_id,revision,created_at,updated_at';
const VISIT_FIELDS = 'id,project_id,owner_id,name,space,width,length,wall_height,plumbing,floor,lighting,photo_name,revision,created_at,updated_at';
const QUOTE_FIELDS = 'id,owner_id,project_id,folio,created_at,totals:snapshot->totals,test_prices:snapshot->test_prices';
const QUOTE_PROJECT = 'project_name:snapshot->project->>name,client:snapshot->project->>client,city:snapshot->project->>city';

type Owned = { id: string; owner_id: string };
type Visit = Owned & { project_id: string };
type Quote = Owned & {
  project_id: string; folio: string; created_at: string; totals: Record<string, string> | null;
  test_prices?: boolean | null;
};
type QuoteEntry = Quote & { project_name: string; client: string; city: string };
type Selection = RoomSelection & { sku: string; name: string };
type Table = 'projects' | 'project_visits' | 'quotations';

function summary(row: Quote) {
  return { id: row.id, folio: row.folio, issued_at: row.created_at, totals: row.totals, ...(row.test_prices ? { test_prices: true } : {}) };
}

function checkOffset(offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(offset + PAGE_SIZE)) {
    throw new AdminError(400, 'INVALID_OFFSET');
  }
}

export function teamWorkspaceService(
  origin: string, secret: string, allowedOrigin?: string,
  features = { rooms: true, quotations: true },
) {
  const admin = adminService(origin, secret, allowedOrigin);
  const rooms = roomService(origin, secret, allowedOrigin);
  const quotes = quotationService(origin, secret, allowedOrigin);

  // This RPC checks the actor's current role. Never reuse its result across requests.
  async function directory(actor: string) {
    const users: { id: string; email: string | null }[] = await admin.listUsers(actor);
    return new Map(users.map(user => [user.id, user.email]));
  }

  async function rows<T extends Owned>(table: Table, query: Record<string, string>): Promise<T[]> {
    const response = await fetch(`${origin}/rest/v1/${table}?${new URLSearchParams(query)}`, {
      headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    const data = await response.json();
    if (!Array.isArray(data) || data.some(row => !uuid(row?.id) || !uuid(row.owner_id))) {
      throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    }
    return data;
  }

  async function ownerOf(table: 'projects' | 'quotations', id: string) {
    const [record] = await rows<Owned>(table, { select: 'id,owner_id', id: `eq.${id}`, limit: '1' });
    if (!record || record.id !== id.toLowerCase()) throw new AdminError(404, 'NOT_FOUND');
    return record.owner_id;
  }

  // Load nested collections in batches with a stable order, independently of the parent page.
  async function children<T extends Owned>(table: 'project_visits' | 'quotations', query: Record<string, string>) {
    const result: T[] = [];
    const limit = 500;
    while (true) {
      const batch = await rows<T>(table, { ...query, limit: String(limit), offset: String(result.length) });
      result.push(...batch);
      if (batch.length < limit) return result;
    }
  }

  async function room(owner: string, roomId: string) {
    const { record, photo_url } = await rooms.get(owner, roomId, true);
    if (record && (record.owner_id !== owner || record.room_id !== roomId)) {
      throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    }
    const selection: Selection[] = record?.snapshot?.selection ?? [];
    return {
      room_id: roomId,
      selection: selection.map(({ product_id, sku, name, target, unit, quantity }) =>
        ({ product_id, sku, name, target, unit, quantity })),
      finishes: chosenFinishes(record?.snapshot?.finishes),
      photo_url,
    };
  }

  return {
    async projects(actor: string, offset: number) {
      checkOffset(offset);
      const users = await directory(actor);
      const page = await rows<Owned>('projects', {
        select: PROJECT_FIELDS, order: 'updated_at.desc,id.desc', limit: String(PAGE_SIZE + 1), offset: String(offset),
      });
      const projects = page.slice(0, PAGE_SIZE);
      const visits = projects.length ? await children<Visit>('project_visits', {
        select: VISIT_FIELDS, project_id: `in.(${projects.map(project => project.id).join(',')})`,
        order: 'created_at.asc,id.asc',
      }) : [];
      // El avance acompaña la lista; si no se puede leer, la lista sale igual.
      const progress: Record<string, RoomChoices> | null = features.rooms && visits.length
        ? await rooms.progress({ rooms: visits.map(visit => visit.id) }).catch(() => null) : null;
      return {
        items: projects.map(project => ({
          ...project,
          owner_email: users.get(project.owner_id) ?? null,
          visits: visits.filter(visit => visit.project_id === project.id && visit.owner_id === project.owner_id)
            .map(visit => ({ ...visit, ...(progress ? { choices: progress[visit.id] ?? roomChoices(null) } : {}) })),
        })),
        next_offset: page.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
      };
    },

    async quotations(actor: string, offset: number) {
      checkOffset(offset);
      const users = await directory(actor);
      const page = await rows<QuoteEntry>('quotations', {
        select: `${QUOTE_FIELDS},${QUOTE_PROJECT}`, order: 'created_at.desc,id.desc',
        limit: String(PAGE_SIZE + 1), offset: String(offset),
      });
      return {
        items: page.slice(0, PAGE_SIZE).map(row => ({
          ...summary(row), project_id: row.project_id, owner_id: row.owner_id,
          owner_email: users.get(row.owner_id) ?? null,
          project_name: row.project_name, client: row.client, city: row.city,
        })),
        next_offset: page.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
      };
    },

    async project(actor: string, id: string) {
      if (!uuid(id)) throw new AdminError(400, 'INVALID_ID');
      await directory(actor);
      const owner = await ownerOf('projects', id);
      const filter = { project_id: `eq.${id}`, owner_id: `eq.${owner}` };
      const belongs = (row: Visit) => row.owner_id === owner && row.project_id === id.toLowerCase();
      const [visits, history] = await Promise.all([
        features.rooms
          ? children<Visit>('project_visits', { ...filter, select: 'id,project_id,owner_id', order: 'created_at.asc,id.asc' })
          : [],
        features.quotations
          ? children<Quote>('quotations', { ...filter, select: QUOTE_FIELDS, order: 'created_at.desc,id.desc' })
          : [],
      ]);
      const eligible = visits.filter(belongs);
      const details = [];
      // Bound simultaneous configuration and photo-signing requests for large projects.
      for (let i = 0; i < eligible.length; i += 6) {
        details.push(...await Promise.all(eligible.slice(i, i + 6).map(visit => room(owner, visit.id))));
      }
      return { rooms: details, quotations: history.filter(belongs).map(summary) };
    },

    async quotation(actor: string, id: string) {
      if (!uuid(id)) throw new AdminError(400, 'INVALID_ID');
      const users = await directory(actor);
      const owner = await ownerOf('quotations', id);
      const document = await quotes.get(owner, id, true);
      return { ...document, owner_id: owner, owner_email: users.get(owner) ?? null };
    },
  };
}
