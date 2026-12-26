import test from 'node:test';
import assert from 'node:assert/strict';
import { projectProgress } from '../app/lib/project-progress.ts';
import { saveDrafts, dataErrorStatus, listDrafts, readProject, reconcile, DraftError, validPhotoName, localDate, projectPayload, visitPayload } from '../app/lib/drafts.ts';

function fixture() {
  return [{ id: 'project-1', name: 'Proyecto', client: 'Cliente de prueba', city: 'Bogotá', date: '2026-11-18', updatedAt: '', dirty: true, visits: [{ id: 'visit-1', name: 'Ambiente 1', space: '', width: '3.20', length: '', wallHeight: '2.40', plumbing: '', floor: '', lighting: '', photoName: '' }] }];
}
function fake() {
  const rows = { projects: new Map(), project_visits: new Map() };
  const calls = [];
  return { rows, calls,
    async list(table, projectId) { return [...rows[table].values()].filter(r => !projectId || (Array.isArray(projectId) ? projectId.includes(r.project_id) : r.project_id === projectId)); },
    async create(table, row) { calls.push({ table, row: structuredClone(row) }); if (!rows[table].has(row.id)) rows[table].set(row.id, { ...row, revision: 1 }); return rows[table].get(row.id); },
    async save(rpc, args) {
      calls.push({ rpc, args });
      const table = rpc === 'save_project_draft' ? 'projects' : 'project_visits';
      const id = args.p_project_id ?? args.p_visit_id;
      const row = rows[table].get(id);
      const payload = Object.fromEntries(Object.entries(args).filter(([k]) => !['p_project_id', 'p_visit_id', 'p_expected_revision'].includes(k)).map(([k,v]) => [k.slice(2),v]));
      const same = Object.entries(payload).every(([k,v]) => row[k] === v);
      if (row.revision !== args.p_expected_revision && !same) return { status: 'revision_conflict' };
      const record = { ...row, ...payload, revision: row.revision + (same ? 0 : 1) };
      rows[table].set(id, record);
      return { status: same ? 'replayed' : 'updated', record };
    }
  };
}
test('maps fields and sends expected revisions through both RPCs', async () => {
  const api = fake(); const result = await saveDrafts(api, fixture(), () => {});
  assert.equal(api.rows.projects.get('project-1').base_date, '2026-11-18');
  assert.equal(api.rows.project_visits.get('visit-1').wall_height, '2.40');
  assert.equal(api.calls.filter(c => c.rpc).length, 2);
  assert.ok(api.calls.filter(c => c.rpc).every(c => c.args.p_expected_revision === 1));
  assert.equal(result[0].dirty, false); assert.equal(result[0].visits[0].dirty, false);
  assert.deepEqual((await listDrafts(api))[0].visits[0].wallHeight, '2.40');
});
test('partial failure keeps project revision and retries visit with same UUID', async () => {
  const api = fake(); const create = api.create; let first = true; let checkpoint;
  api.create = async (table, row) => { if (table === 'project_visits' && first) { first = false; throw new Error('connection'); } return create(table, row); };
  await assert.rejects(saveDrafts(api, fixture(), p => checkpoint = p));
  assert.equal(checkpoint[0].revision, 1); assert.equal(checkpoint[0].visits[0].creation.id, 'visit-1');
  const result = await saveDrafts(api, checkpoint, p => checkpoint = p);
  assert.equal(api.rows.projects.size, 1); assert.equal(api.rows.project_visits.size, 1);
  assert.equal(result[0].visits[0].revision, 1);
});
test('lost INSERT response and later editing replays original snapshot then saves edit', async () => {
  const api = fake(); const create = api.create; let first = true; let checkpoint;
  api.create = async (table,row) => { const result = await create(table,row); if (first) { first = false; throw new Error('lost response'); } return result; };
  await assert.rejects(saveDrafts(api, fixture(), p => checkpoint = p));
  checkpoint[0].name = 'Edited after timeout';
  const result = await saveDrafts(api, checkpoint, p => checkpoint = p);
  assert.equal(api.rows.projects.size, 1); assert.equal(api.rows.projects.get('project-1').name, 'Edited after timeout');
  assert.equal(result[0].revision, 2);
});
test('UUID reuse with different content is not overwritten', async () => {
  const api = fake(); api.rows.projects.set('project-1', { id: 'project-1', ...projectPayload(fixture()[0]), name: 'Other', revision: 2 });
  await assert.rejects(saveDrafts(api, fixture(), () => {}), e => e.status === 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(api.rows.projects.get('project-1').name, 'Other');
});
test('CAS conflict preserves local content and expected revision on refresh', async () => {
  const api = fake(); let local = await saveDrafts(api, fixture(), () => {});
  local[0].visits[0].width = '4'; local[0].visits[0].dirty = true;
  api.rows.project_visits.set('visit-1', { ...api.rows.project_visits.get('visit-1'), width: '5', revision: 2 });
  await assert.rejects(saveDrafts(api, local, () => {}), e => e.status === 'revision_conflict' && e.id === 'visit-1');
  const recovered = reconcile(local, await listDrafts(api));
  assert.equal(recovered[0].visits[0].width, '4'); assert.equal(recovered[0].visits[0].revision, 1);
});
test('lost RPC response is replayed without another revision', async () => {
  const api = fake(); let local = await saveDrafts(api, fixture(), () => {});
  local[0].city = 'Cali'; local[0].dirty = true;
  const save = api.save; let first = true;
  api.save = async (...args) => { const result = await save(...args); if (first) { first = false; throw new Error('response lost'); } return result; };
  await assert.rejects(saveDrafts(api, local, () => {}));
  const result = await saveDrafts(api, local, () => {});
  assert.equal(result[0].revision, 2); assert.equal(result[0].dirty, false);
});
for (const status of ['not_found', 'validation_error', 'unauthenticated']) test(`keeps draft on ${status}`, async () => {
  const api = fake(); const input = await saveDrafts(api, fixture(), () => {}); input[0].dirty = true;
  api.save = async () => ({ status });
  await assert.rejects(saveDrafts(api, input, () => {}), e => e instanceof DraftError && e.status === status);
  assert.equal(input[0].dirty, true);
});
test('durable checkpoint failure stops writes', async () => {
  const api = fake(); await assert.rejects(saveDrafts(api, fixture(), () => { throw new Error('quota'); }));
  assert.equal(api.calls.length, 0);
});
test('photo basename byte limits and calendar date', () => {
  for (const value of ['', 'diseño-áé.png', 'a'.repeat(255)]) assert.ok(validPhotoName(value));
  for (const value of ['a'.repeat(256), 'é'.repeat(128), '.', '..', 'a/b', 'a\\b', 'a\n']) assert.equal(validPhotoName(value), false);
  assert.equal(localDate(new Date(2026, 10, 18, 23, 59)), '2026-11-18');
  assert.equal(visitPayload(fixture()[0].visits[0]).wall_height, '2.40');
});

test('missing schema is distinct from network, validation and permission errors', () => {
 for (const code of ['PGRST205','PGRST202','PGRST204','42703']) assert.equal(dataErrorStatus(code,404),'schema_not_ready');
 assert.equal(dataErrorStatus('42501',403),'not_found');
 assert.equal(dataErrorStatus('23514',400),'validation_error');
 assert.equal(dataErrorStatus(undefined,503),'network_or_schema_error');
});

test('project type only travels once the project knows it', async () => {
  const base = fixture()[0];
  assert.equal('project_type' in projectPayload(base), false);
  // Antes de la migración de constructoras no viajan campos de constructora.
  assert.deepEqual(Object.keys(projectPayload({ ...base, projectType: 'remodelacion' })).filter(k => k.startsWith('builder')), []);
  const obra = { ...base, projectType: 'obra_gris', builderId: 'b-1', builderProjectId: 'bp-1', builderUnitId: 'u-1' };
  assert.equal(projectPayload(obra).builder_project_id, 'bp-1');
  assert.equal(projectPayload(obra).builder_unit_id, 'u-1');
  // Volver a Remodelación limpia el vínculo con la constructora.
  const back = projectPayload({ ...obra, projectType: 'remodelacion', builderId: '', builderProjectId: '', builderUnitId: '' });
  assert.equal(back.builder_id, null);
  assert.equal(back.builder_project_id, null);
  assert.equal(back.builder_unit_id, null);
  const api = fake();
  await saveDrafts(api, [obra], () => {});
  assert.equal(api.rows.projects.get('project-1').project_type, 'obra_gris');
  assert.equal(api.rows.projects.get('project-1').builder_id, 'b-1');
  assert.equal(api.rows.projects.get('project-1').builder_unit_id, 'u-1');
  const migrated = await listDrafts({ async list(table) { return table === 'projects' ? [{ id: 'p', revision: 1, name: 'n', client: 'c', city: 'Cali', base_date: '2026-12-17', project_type: 'obra_gris', builder_id: 'b-1', builder_project_id: 'bp-1', builder_unit_id: 'u-1' }] : []; } });
  assert.equal(migrated[0].builderProjectId, 'bp-1');
  assert.equal(migrated[0].builderUnitId, 'u-1');
  const legacy = await listDrafts({ async list(table) { return table === 'projects' ? [{ id: 'p', revision: 1, name: 'n', client: 'c', city: 'Cali', base_date: '2026-12-17' }] : []; } });
  assert.equal(legacy[0].projectType, undefined);
});
test('team projects are judged with their own type and never look empty while their progress is unknown', () => {
  const visit = { id: 'v', name: 'Cocina', space: 'Cocina', width: '', length: '', wallHeight: '', plumbing: '', floor: '', lighting: '', photoName: '', revision: 1 };
  const row = { id: 'p', revision: 1, name: 'n', client: 'c', city: 'Cali', base_date: '2026-12-17', project_type: 'obra_gris', builder_id: 'b', builder_project_id: 'bp', builder_unit_id: 'u' };
  const nothing = { finishes: 0, missing: ['piso', 'muros', 'cielo raso'] };
  const choicesOf = (v, own) => v.choices ?? (own ? nothing : undefined);
  const project = { ...readProject(row, [visit]), readOnly: true };
  assert.equal(projectProgress(project, choicesOf).label, '1 ambiente');
  assert.equal(projectProgress({ ...project, readOnly: false }, choicesOf).label, '0 de 1 ambiente listo');
  // Obra gris no pide medidas: con sus tres decisiones está listo.
  const done = { ...visit, choices: { finishes: 3, missing: [] } };
  assert.equal(projectProgress({ ...project, visits: [done] }, choicesOf).label, '1 de 1 ambiente listo');
});
test('only the lack of an answer is reported as being offline', () => {
  assert.equal(dataErrorStatus('', 0), 'offline');
  assert.equal(dataErrorStatus('', 503), 'network_or_schema_error');
  assert.equal(dataErrorStatus('57014', 500), 'network_or_schema_error');
});
