import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { builderUnitService, unitDetails } from '../src/builder-units.ts';
import { handleApi } from '../src/api.ts';

const origin = 'https://example.supabase.co', secret = 'sb_secret_test';
const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', request_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', plan = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const service = builderUnitService(origin, secret, origin);
const details = { builder: 'Constructora Uno', project: 'Torre Norte', area_m2: 63.5, plan_label: 'Tipo A' };
const unit = { id, version: 'v1', state: 'review', ...details, plan_path: null, zones: 0, projects: 0, priced_cities: [] };
/** Responde por fragmento de dirección y anota cada llamada. */
function server(t, answers) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const u = String(url), method = init.method ?? 'GET';
    calls.push({ u, method, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body, headers: init.headers });
    const answer = Object.entries(answers).find(([part]) => (method + ' ' + u).includes(part));
    if (!answer) throw new Error('Unexpected request: ' + method + ' ' + u);
    return typeof answer[1] === 'function' ? answer[1](init) : Response.json(answer[1]);
  });
  return calls;
}
const sent = (calls, action) => calls.find(c => c.u.endsWith('/rpc/' + action))?.body;

test('a new unit is created in review, and a correction sends the version that was on screen', async t => {
  const calls = server(t, { 'rpc/': { status: 'ok', unit } });
  assert.deepEqual(await service.save(actor, { request_id, ...details, builder: '  Constructora   Uno ' }), { unit });
  const data = { p_builder: 'Constructora Uno', p_project: 'Torre Norte', p_area_m2: 63.5, p_plan_path: null, p_plan_label: 'Tipo A' };
  assert.deepEqual(sent(calls, 'create_builder_unit'), { p_actor_id: actor, p_request_id: request_id, ...data });
  await service.save(actor, { id, expected_version: 'v1', ...details, plan_label: ' ' });
  assert.deepEqual(sent(calls, 'update_builder_unit'), { p_actor_id: actor, p_unit_id: id, p_expected_version: 'v1', ...data, p_plan_label: null });
  // Pasar el proyecto a otra constructora se pide aparte: el nombre solo, sin más, es una corrección.
  calls.length = 0;
  await service.save(actor, { id, expected_version: 'v1', ...details, builder: 'Constructora Dos', change_builder: true });
  assert.deepEqual(sent(calls, 'update_builder_unit'), { p_actor_id: actor, p_unit_id: id, p_expected_version: 'v1', ...data, p_builder: 'Constructora Dos', p_change_builder: true });
  await service.setState(actor, id, 'publish');
  assert.deepEqual(sent(calls, 'set_builder_unit_state'), { p_actor_id: actor, p_unit_id: id, p_action: 'publish' });
});

test('incomplete or strange units never reach the database', async t => {
  const calls = server(t, {});
  for (const wrong of [{ builder: ' ' }, { project: '' }, { builder: 'x'.repeat(161) }, { plan_label: 'x'.repeat(161) }, { area_m2: 0 }, { area_m2: -5 },
    { area_m2: 1000 }, { area_m2: 63.555 }, { area_m2: '63' }, { area_m2: NaN }, { area_m2: null }]) {
    assert.equal(unitDetails({ ...details, ...wrong }), null, JSON.stringify(wrong));
    await assert.rejects(service.save(actor, { request_id, ...details, ...wrong }), { status: 400, code: 'INVALID_BUILDER_UNIT' });
  }
  for (const area_m2 of [0.07, 36.15, 57.29, 64.35, 999.99]) assert.equal(unitDetails({ ...details, area_m2 }).area_m2, area_m2);
  for (const input of [null, details, { ...details, request_id: 'x' }, { ...details, id }, { ...details, id: 'x', expected_version: 'v1' }])
    await assert.rejects(service.save(actor, input), { status: 400, code: 'INVALID_BUILDER_UNIT' });
  for (const [target, action] of [[id, 'borrar'], ['x', 'publish'], [id, undefined]])
    await assert.rejects(service.setState(actor, target, action), { status: 400, code: 'INVALID_BUILDER_UNIT' });
  for (const key of [`plans/${request_id}/${plan}.png`, `catalog/${actor}/${plan}.png`, `plans/${actor}/../${plan}.png`, `plans/${actor}/${plan}.pdf`, 7])
    await assert.rejects(service.save(actor, { request_id, ...details, plan_key: key }), { status: 400, code: 'INVALID_PLAN_IMAGE' });
  assert.equal(calls.length, 0);
});

test('the plan is cleaned, kept in the private space of the team and the upload is discarded', async t => {
  const png = await sharp({ create: { width: 3000, height: 1500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const key = `plans/${actor}/${plan}.png`;
  let kept;
  const calls = server(t, {
    [`GET ${origin}/storage/v1/object/authenticated/room-draft-photos/${key}`]: () => new Response(png),
    [`POST ${origin}/storage/v1/object/builder-plans/${plan}.webp`]: init => { kept = Buffer.from(init.body); return Response.json({}); },
    'rpc/create_builder_unit': { status: 'ok', unit },
    [`DELETE ${origin}/storage/v1/object/room-draft-photos/${key}`]: {},
  });
  await service.save(actor, { request_id, ...details, plan_key: key });
  const { format, width, height } = await sharp(kept).metadata();
  assert.deepEqual({ format, width, height }, { format: 'webp', width: 2400, height: 1200 });
  assert.ok((await sharp(kept).raw().toBuffer())[0] > 250);
  assert.equal(sent(calls, 'create_builder_unit').p_plan_path, `${plan}.webp`);
  assert.equal(calls.at(-1).method, 'DELETE');
});

test('a retry reuses the plan already kept, and a refused unit keeps its upload for the next try', async t => {
  const key = `plans/${actor}/${plan}.jpg`;
  let kept = true, upload = () => Response.json({}, { status: 400 }), status = 'ok';
  const calls = server(t, {
    'authenticated/room-draft-photos': () => upload(), 'HEAD ': () => new Response(null, { status: kept ? 200 : 400 }),
    'rpc/create_builder_unit': () => Response.json({ status, unit }), 'DELETE ': {}, 'POST ': {},
  });
  await service.save(actor, { request_id, ...details, plan_key: key });
  assert.equal(sent(calls, 'create_builder_unit').p_plan_path, `${plan}.webp`);
  kept = false;
  await assert.rejects(service.save(actor, { request_id, ...details, plan_key: key }), { status: 400, code: 'INVALID_PLAN_IMAGE' });
  upload = () => new Response('no soy un plano');
  await assert.rejects(service.save(actor, { request_id, ...details, plan_key: key }), { status: 400, code: 'INVALID_PLAN_IMAGE' });
  const jpg = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  upload = () => new Response(jpg);
  status = 'unit_exists';
  const before = calls.filter(c => c.method === 'DELETE').length;
  await assert.rejects(service.save(actor, { request_id, ...details, plan_key: key }), { status: 409, code: 'BUILDER_UNIT_EXISTS' });
  assert.equal(calls.filter(c => c.method === 'DELETE').length, before);
});

test('each refusal of the database reaches the screen with its reason', async t => {
  let status = '';
  server(t, { 'rpc/': () => status === 'caída' ? Response.json({}, { status: 500 }) : Response.json({ status }) });
  for (const [answer, http, code] of [['forbidden', 403, 'ADMIN_REQUIRED'], ['not_found', 404, 'BUILDER_UNIT_NOT_FOUND'], ['version_conflict', 409, 'BUILDER_UNIT_CONFLICT'],
    ['unit_exists', 409, 'BUILDER_UNIT_EXISTS'], ['name_exists', 409, 'BUILDER_NAME_EXISTS'], ['area_in_use', 409, 'BUILDER_AREA_IN_USE'], ['builder_in_use', 409, 'BUILDER_IN_USE'],
    ['not_ready', 409, 'BUILDER_UNIT_NOT_READY'], ['invalid_unit', 400, 'INVALID_BUILDER_UNIT'], ['caída', 503, 'ADMIN_BACKEND_UNAVAILABLE'], ['otra', 503, 'ADMIN_BACKEND_UNAVAILABLE']]) {
    status = answer;
    await assert.rejects(service.setState(actor, id, 'publish'), { status: http, code });
  }
});

test('only an administrator reaches the builder units, whatever the action', async () => {
  let role = 'asesor';
  const config = { url: origin, key: 'sb_publishable_test', allowedOrigin: origin };
  const fetcher = async url => Response.json(String(url).endsWith('/auth/v1/user') ? { id: actor } : role);
  const done = [];
  const builderUnits = Object.fromEntries(['list', 'save', 'setState', 'upload'].map(name => [name, async (...input) => { done.push([name, ...input]); return { ok: true }; }]));
  const request = (path, body) => handleApi(new Request(`https://app.test/api/v1/${path}`, { method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), path.split('/'), config, { fetcher, builderUnits });
  const base = 'admin/catalog/builder-units', all = [[base], [base, details], [base + '/plan', { size_bytes: 1 }], [base + '/state', { id, action: 'retire' }]];
  for (const [path, body] of all) assert.equal((await request(path, body)).status, 403);
  assert.equal(done.length, 0);
  role = 'administrador';
  for (const [path, body] of all) assert.equal((await request(path, body)).status, 200);
  assert.deepEqual(done, [['list', actor], ['save', actor, details], ['upload', actor, { size_bytes: 1 }], ['setState', actor, id, 'retire']]);
  assert.equal((await request(base + '/otra', {})).status, 404);
});
