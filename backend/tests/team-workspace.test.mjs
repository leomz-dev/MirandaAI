import test from 'node:test';
import assert from 'node:assert/strict';
import { teamWorkspaceService } from '../src/team-workspace.ts';

const origin = 'http://127.0.0.1:54321';
const secret = 'sb_secret_local_test';
const id = () => crypto.randomUUID();
const admin = id(), advisor = id();
const visit = project => ({ id: id(), owner_id: project.owner_id, project_id: project.id, name: 'Cocina', width: '4' });
const quote = project => ({
  id: id(), owner_id: project.owner_id, project_id: project.id, folio: 'COT-2026-00001',
  created_at: '2026-12-12T13:00:00Z', idempotency_key: id(),
  snapshot: {
    project: { id: project.id, name: 'Proyecto al emitir', client: 'Cliente original', city: 'Barranquilla' },
    totals: { total_minor: '500000' }, lines: [{ name: 'Piso' }],
  },
});

// Project only the fields requested by PostgREST, including nested JSON aliases.
function projectFields(row, select) {
  if (select === '*') return row;
  return Object.fromEntries(select.split(',').map(field => {
    const [alias, source = alias] = field.split(':');
    const value = source.split(/->>?/).reduce((item, key) => item?.[key], row);
    return [alias, value];
  }));
}

function workspace(t) {
  const own = { id: id(), owner_id: admin, name: 'Oficina' };
  const other = { id: id(), owner_id: advisor, name: 'Nombre actualizado', client: 'Cliente actualizado' };
  const tables = {
    projects: [own, other],
    project_visits: [visit(own), visit(other)],
    quotations: [quote(own), quote(other)],
    room_configuration_drafts: [],
    quotation_documents: [],
  };
  const calls = [];
  let authorized = true;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const { pathname, searchParams } = new URL(input);
    const method = options.method ?? 'GET';
    calls.push({ pathname, method, params: Object.fromEntries(searchParams) });
    assert.equal(options.headers.apikey, secret);
    assert.equal(options.cache, 'no-store');
    if (pathname === '/rest/v1/rpc/admin_list_users') {
      const { p_actor } = JSON.parse(options.body);
      return Response.json(p_actor === admin && authorized ? {
        status: 'ok', users: [
          { id: admin, email: 'admin@example.test' },
          { id: advisor, email: 'asesor@example.test' },
        ],
      } : { status: 'forbidden' });
    }
    if (pathname.startsWith('/storage/v1/object/sign/')) {
      return Response.json({ signedURL: '/object/sign/fixture?token=signed' });
    }
    const table = tables[pathname.slice('/rest/v1/'.length)];
    if (!table || method !== 'GET') throw new Error(`Unexpected ${method} ${pathname}`);
    const rows = table.filter(row => [...searchParams].every(([key, value]) => {
      if (value.startsWith('eq.')) return row[key] === value.slice(3);
      if (value.startsWith('in.(')) return value.slice(4, -1).split(',').includes(row[key]);
      return true;
    }));
    const offset = Number(searchParams.get('offset'));
    const limit = Number(searchParams.get('limit') ?? 1000);
    return Response.json(rows.slice(offset, offset + limit).map(row => projectFields(row, searchParams.get('select'))));
  });
  return {
    own, other, tables, calls, revoke: () => { authorized = false; },
    service: teamWorkspaceService(origin, secret),
  };
}

test('all four reads verify current admin access, including after revocation on the same service', async t => {
  const { service, calls, other, tables, revoke } = workspace(t);
  await service.projects(admin, 0);
  revoke();
  calls.length = 0;
  for (const actor of [admin, advisor]) {
    for (const [method, arg] of [['projects', 0], ['project', other.id], ['quotations', 0], ['quotation', tables.quotations[1].id]]) {
      await assert.rejects(service[method](actor, arg), { status: 403, code: 'ADMIN_REQUIRED' });
    }
  }
  assert.equal(calls.length, 8);
  assert.ok(calls.every(call => call.pathname === '/rest/v1/rpc/admin_list_users'));
});

test('the project list carries what is chosen in each room and survives without it', async t => {
  const { service, tables, own, other } = workspace(t);
  const [mine, theirs] = tables.project_visits;
  tables.room_configuration_drafts.push({ room_id: theirs.id, owner_id: other.owner_id, snapshot: { selection: [{ target: 'Piso' }], finishes: { ceiling: 'estuco' } } });
  const read = async () => new Map((await service.projects(admin, 0)).items.map(p => [p.id, p.visits[0]]));
  // Sin la constructora y el metraje, un proyecto de obra gris se mediría como una remodelación.
  Object.assign(other, { project_type: 'obra_gris', builder_id: id(), builder_project_id: id(), builder_unit_id: id() });
  const { items } = await service.projects(admin, 0);
  for (const field of ['project_type', 'builder_id', 'builder_project_id', 'builder_unit_id']) assert.equal(items.find(p => p.id === other.id)[field], other[field]);
  const visits = await read();
  assert.deepEqual(visits.get(other.id).choices, { finishes: 2, missing: ['muros'] });
  // Un ambiente sin nada guardado también se conoce: está sin empezar.
  assert.deepEqual(visits.get(own.id).choices, { finishes: 0, missing: ['piso', 'muros', 'cielo raso'] });
  assert.equal(visits.get(own.id).id, mine.id);
  delete tables.room_configuration_drafts;
  assert.equal('choices' in (await read()).get(other.id), false);
});

test('invalid IDs and offsets cannot reach storage, missing resources return 404', async t => {
  const { service, calls } = workspace(t);
  for (const method of ['projects', 'quotations']) {
    for (const offset of [-1, NaN, 1.2, Number.MAX_SAFE_INTEGER, '0']) {
      await assert.rejects(service[method](admin, offset), { status: 400, code: 'INVALID_OFFSET' });
    }
  }
  await assert.rejects(service.projects('invalid', 0), { status: 400, code: 'INVALID_USER' });
  for (const method of ['project', 'quotation']) {
    await assert.rejects(service[method](admin, 'invalid'), { status: 400, code: 'INVALID_ID' });
  }
  assert.equal(calls.length, 0);
  for (const method of ['project', 'quotation']) {
    await assert.rejects(service[method](admin, id()), { status: 404, code: 'NOT_FOUND' });
  }
});

test('global pages include the administrator and advisors and never truncate a project’s visits', async t => {
  const { service, other, tables, calls } = workspace(t);
  tables.projects.push(...Array.from({ length: 49 }, () => ({ ...other, id: id() })));
  tables.project_visits.push(...Array.from({ length: 500 }, () => visit(other)));
  tables.project_visits.push({ ...visit(other), owner_id: admin });
  const first = await service.projects(admin, 0);
  assert.equal(first.items.length, 50);
  assert.equal(first.next_offset, 50);
  assert.equal(first.items[0].owner_email, 'admin@example.test');
  assert.equal(first.items[0].visits.length, 1);
  assert.equal(first.items[1].owner_email, 'asesor@example.test');
  assert.equal(first.items[1].visits.length, 501);
  assert.ok(first.items[1].visits.every(row => row.owner_id === advisor && row.project_id === other.id));
  const last = await service.projects(admin, first.next_offset);
  assert.equal(last.items.length, 1);
  assert.equal(last.items[0].id, tables.projects[50].id);
  assert.equal(last.next_offset, null);
  assert.ok(calls.filter(call => call.pathname === '/rest/v1/projects').every(call => call.params.order === 'updated_at.desc,id.desc'));
});

test('quotation pages use issued names and totals without retrieving full snapshots or idempotency keys', async t => {
  const { service, other, tables, calls } = workspace(t);
  tables.quotations.push(...Array.from({ length: 49 }, () => quote(other)));
  tables.quotations[2].snapshot = { ...tables.quotations[2].snapshot, test_prices: true };
  const first = await service.quotations(admin, 0);
  const row = tables.quotations[1];
  // Una cotización con precios de prueba se distingue en la lista sin abrirla.
  assert.deepEqual(first.items.map(item => item.test_prices).slice(0, 4), [undefined, undefined, true, undefined]);
  assert.equal(first.items.length, 50);
  assert.equal(first.next_offset, 50);
  assert.equal(first.items[0].owner_email, 'admin@example.test');
  assert.deepEqual(first.items[1], {
    id: row.id, issued_at: row.created_at, folio: row.folio, totals: row.snapshot.totals,
    owner_id: advisor, owner_email: 'asesor@example.test', project_id: other.id,
    project_name: 'Proyecto al emitir', client: 'Cliente original', city: 'Barranquilla',
  });
  const last = await service.quotations(admin, 50);
  assert.equal(last.items.length, 1);
  assert.equal(last.next_offset, null);
  const queries = calls.filter(call => call.pathname === '/rest/v1/quotations');
  assert.equal(queries.length, 2);
  for (const { params } of queries) {
    assert.equal(params.order, 'created_at.desc,id.desc');
    assert.ok(!params.select.split(',').includes('snapshot'));
  }
});

test('project detail isolates each room, exposes just selection fields and signs valid photos only', async t => {
  const { service, other, tables, calls } = workspace(t);
  const room = tables.project_visits[1], second = visit(other);
  tables.project_visits.push(second, visit(other));
  const item = { product_id: id(), sku: 'PIS-001', name: 'Piso', target: 'Piso', unit: 'm2', quantity: '12' };
  const key = `${advisor}/${room.id}/${id()}.jpg`;
  tables.room_configuration_drafts.push(
    { room_id: room.id, owner_id: admin, snapshot: { selection: [{ name: 'Ajeno' }] } },
    { room_id: room.id, owner_id: advisor, snapshot: { photo_key: key, selection: [{ ...item, approval: 'approved' }], finishes: { wall: 'estucado_liso', ceiling: 'sin_intervencion' } } },
    { room_id: second.id, owner_id: advisor, snapshot: { photo_key: `${admin}/${second.id}/${id()}.jpg`, selection: [] } },
  );
  tables.quotations.push(...Array.from({ length: 500 }, () => quote(other)));
  const result = await service.project(admin, other.id);
  assert.deepEqual(result.rooms, [
    { room_id: room.id, selection: [item], finishes: [{ key: 'wall', target: 'Paredes', name: 'Estucado liso' }], photo_url: `${origin}/storage/v1/object/sign/fixture?token=signed` },
    { room_id: second.id, selection: [], finishes: [], photo_url: null },
    { room_id: tables.project_visits[3].id, selection: [], finishes: [], photo_url: null },
  ]);
  assert.equal(result.quotations.length, 501);
  const q = tables.quotations[1];
  assert.deepEqual(result.quotations[0], { id: q.id, folio: q.folio, issued_at: q.created_at, totals: q.snapshot.totals });
  assert.deepEqual(calls.filter(call => call.method === 'POST').map(call => call.pathname), [
    '/rest/v1/rpc/admin_list_users', `/storage/v1/object/sign/room-draft-photos/${key}`,
  ]);
});

test('disabled project features skip queries for their respective data', async t => {
  const { other, calls } = workspace(t);
  for (const features of [{ rooms: false, quotations: true }, { rooms: true, quotations: false }]) {
    calls.length = 0;
    const service = teamWorkspaceService(origin, secret, undefined, features);
    const result = await service.project(admin, other.id);
    assert.equal(result.rooms.length, Number(features.rooms));
    assert.equal(result.quotations.length, Number(features.quotations));
    assert.equal(calls.some(call => call.pathname === '/rest/v1/room_configuration_drafts'), features.rooms);
    assert.equal(calls.some(call => call.pathname === '/rest/v1/quotations'), features.quotations);
  }
});

test('reading a team quotation never creates a pending PDF and signs archived PDFs under the actual owner', async t => {
  const { service, tables, calls } = workspace(t);
  const q = tables.quotations[1];
  const pending = await service.quotation(admin, q.id);
  assert.equal(pending.owner_id, advisor);
  assert.equal(pending.owner_email, 'asesor@example.test');
  assert.deepEqual(pending.lines, q.snapshot.lines);
  assert.equal(pending.pdf_status, 'pending');
  assert.equal(pending.pdf_url, null);
  const key = `${advisor}/${q.id}.pdf`;
  tables.quotation_documents.push({ quotation_id: q.id, owner_id: advisor, status: 'archived', storage_key: key });
  const archived = await service.quotation(admin, q.id);
  assert.equal(archived.pdf_status, 'archived');
  assert.equal(archived.pdf_url, `${origin}/storage/v1/object/sign/fixture?token=signed`);
  assert.deepEqual(calls.filter(call => call.method === 'POST').map(call => call.pathname), [
    '/rest/v1/rpc/admin_list_users', '/rest/v1/rpc/admin_list_users',
    `/storage/v1/object/sign/quotation-pdfs/${key}`,
  ]);
});
