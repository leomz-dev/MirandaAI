import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { catalogReferenceService } from '../src/catalog-references.ts';
import { catalogPreview } from '../src/catalog-preview.ts';

const origin = 'https://example.supabase.co', secret = 'sb_secret_test';
const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', request_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const batch = 'ca7a1060-0000-4000-8000-000000000001', photo = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const service = catalogReferenceService(origin, secret, origin);
const details = { sku: 'PIS-020', name: 'Piso nuevo', category: 'Piso', material: 'Porcelanato', finish: 'Beige', dimensions: '60 x 60', spaces: ['Cocina', 'Baño'] };
const price = { city: 'Cali', unit: 'm2', amount_cop: '74400', valid_from: '2027-01-01', valid_until: '2028-01-01' };
const stored = { status: 'ok', id: batch + ':2', version: 'v1', created: true, archived: false, rooms: 0, details, images: [], prices: [price] };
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

test('a new reference is created with its spaces, its kind of work and its prices', async t => {
  const calls = server(t, { 'rpc/create_catalog_reference': stored });
  const saved = await service.save(actor, { request_id, details: { ...details, sku: ' pis-020 ' }, prices: [price] });
  assert.deepEqual(saved, { id: batch + ':2', version: 'v1', created: true, archived: false, rooms: 0, details, prices: [price], images: [] });
  assert.deepEqual(calls[0].body, { p_actor_id: actor, p_request_id: request_id, p_details: { ...details, surface: true }, p_photo: null, p_prices: [price] });
  await service.save(actor, { request_id, details: { ...details, category: 'Grifería', spaces: ['Todos'] }, prices: [] });
  assert.equal(calls[1].body.p_details.surface, false);
});

test('correcting a reference sends the version that was on screen', async t => {
  const calls = server(t, { 'rpc/update_catalog_reference': stored });
  await service.save(actor, { id: batch + ':2', expected_version: 'v1', details, prices: [] });
  assert.deepEqual(calls[0].body, { p_actor_id: actor, p_batch_id: batch, p_source_row: 2, p_expected_version: 'v1', p_details: { ...details, surface: true }, p_photo: null, p_prices: [] });
});

test('incomplete or strange references never reach the database', async t => {
  const calls = server(t, {});
  const bad = [{ ...details, name: ' ' }, { ...details, category: '' }, { ...details, sku: 'con espacio' }, { ...details, sku: '' }, { ...details, spaces: [] },
    { ...details, spaces: ['Garaje'] }, { ...details, spaces: ['Todos', 'Cocina'] }, { ...details, spaces: ['Cocina', 'Cocina'] }, { ...details, material: 7 },
    { ...details, finish: 'x'.repeat(501) }, null, 'x'];
  for (const wrong of bad) await assert.rejects(service.save(actor, { request_id, details: wrong, prices: [] }), { status: 400, code: 'INVALID_CATALOG_EDIT' });
  for (const input of [{ details, prices: [] }, { request_id: 'x', details, prices: [] }, { request_id, details, prices: [{ ...price, amount_cop: '0' }] }, { request_id, details },
    { id: 'x:2', expected_version: 'v1', details, prices: [] }, { id: batch + ':2', details, prices: [] }, null])
    await assert.rejects(service.save(actor, input), { status: 400, code: 'INVALID_CATALOG_EDIT' });
  for (const key of [`catalog/${request_id}/${photo}.jpg`, `catalog/${actor}/../${photo}.jpg`, `catalog/${actor}/${photo}.webp`, 7])
    await assert.rejects(service.save(actor, { request_id, details, prices: [], photo_key: key }), { status: 400, code: 'INVALID_REFERENCE_PHOTO' });
  await assert.rejects(service.setArchived(actor, batch + ':2', 'si'), { status: 400 });
  assert.equal(calls.length, 0);
});

test('each refusal reaches the form with its reason', async t => {
  let status = '';
  server(t, { 'rpc/': () => status === 'caída' ? Response.json({}, { status: 500 }) : Response.json({ status }) });
  for (const [answer, http, code] of [['forbidden', 403, 'ADMIN_REQUIRED'], ['not_found', 404, 'REFERENCE_NOT_FOUND'], ['archived', 409, 'REFERENCE_ARCHIVED'],
    ['version_conflict', 409, 'REFERENCE_CONFLICT'], ['sku_exists', 409, 'REFERENCE_CODE_CONFLICT'], ['invalid_reference', 400, 'INVALID_CATALOG_EDIT'],
    ['invalid_price', 400, 'INVALID_CATALOG_EDIT'], ['price_overlap', 400, 'INVALID_CATALOG_EDIT'], ['caída', 503, 'ADMIN_BACKEND_UNAVAILABLE']]) {
    status = answer;
    await assert.rejects(service.save(actor, { request_id, details, prices: [] }), { status: http, code });
  }
});

test('the photo becomes a clean JPG with a white background and the upload is discarded', async t => {
  const png = await sharp({ create: { width: 40, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const key = `catalog/${actor}/${photo}.png`;
  let kept;
  const calls = server(t, {
    'GET https://example.supabase.co/rest/v1/catalog_image_import_staging': [],
    [`GET ${origin}/storage/v1/object/authenticated/room-draft-photos/${key}`]: () => new Response(png),
    [`POST ${origin}/storage/v1/object/catalog-reference-staging/app/${photo}.jpg`]: init => { kept = Buffer.from(init.body); return Response.json({}); },
    'rpc/create_catalog_reference': { ...stored, images: [`app/${photo}.jpg`] },
    [`DELETE ${origin}/storage/v1/object/room-draft-photos/${key}`]: {},
    '/storage/v1/object/sign/catalog-reference-staging': [{ path: `app/${photo}.jpg`, signedURL: '/object/sign/foto' }],
  });
  const saved = await service.save(actor, { request_id, details, prices: [], photo_key: key });
  assert.deepEqual(saved.images, [{ url: `${origin}/storage/v1/object/sign/foto` }]);
  const image = sharp(kept);
  assert.equal((await image.metadata()).format, 'jpeg');
  assert.ok((await image.raw().toBuffer())[0] > 250);
  const sent = calls.find(c => c.u.includes('create_catalog_reference')).body.p_photo;
  assert.deepEqual({ ...sent, sha256: sent.sha256.length }, { filename: `${photo}.jpg`, storage_key: `app/${photo}.jpg`, sha256: 64, size_bytes: kept.length });
  assert.ok(calls.some(c => c.method === 'DELETE'));
});

test('a retry reuses the photo that was already kept, and a file that is not an image is refused', async t => {
  const known = { sha256: 'd'.repeat(64), size_bytes: 9 };
  const key = `catalog/${actor}/${photo}.jpg`;
  let rows = [known];
  const calls = server(t, {
    'rest/v1/catalog_image_import_staging': () => Response.json(rows),
    'authenticated/room-draft-photos': () => new Response('no soy una foto'),
    'rpc/create_catalog_reference': stored, 'DELETE ': {},
  });
  await service.save(actor, { request_id, details, prices: [], photo_key: key });
  assert.deepEqual(calls.find(c => c.u.includes('create_catalog_reference')).body.p_photo, { filename: `${photo}.jpg`, storage_key: `app/${photo}.jpg`, ...known });
  assert.ok(!calls.some(c => c.u.includes('authenticated')));
  rows = [];
  await assert.rejects(service.save(actor, { request_id, details, prices: [], photo_key: key }), { status: 400, code: 'INVALID_REFERENCE_PHOTO' });
});

test('an upload is only prepared for JPG or PNG up to 12 MB', async t => {
  server(t, { 'object/upload/sign/room-draft-photos/catalog/': { url: '/object/upload/sign/x' } });
  const intent = await service.upload(actor, { mime_type: 'image/png', size_bytes: 10 });
  assert.match(intent.photo_key, new RegExp(`^catalog/${actor}/[0-9a-f-]{36}\\.png$`));
  assert.equal(intent.upload_url, `${origin}/storage/v1/object/upload/sign/x`);
  for (const input of [{ mime_type: 'image/webp', size_bytes: 10 }, { mime_type: 'image/png', size_bytes: 12582913 }, { mime_type: 'image/png', size_bytes: 0 }, null])
    await assert.rejects(service.upload(actor, input), { status: 400, code: 'INVALID_REFERENCE_PHOTO' });
});

test('the form knows every code in use, also beyond the first page', async t => {
  const row = n => ({ sku: `MUE-${n}`, category: 'Closets' });
  const calls = server(t, { 'offset=0': Array.from({ length: 1000 }, (_, n) => row(n)), 'offset=1000': [{ sku: 'PIS-001 ', category: 'Piso' }] });
  const { codes } = await service.form();
  assert.equal(codes.length, 1001);
  assert.deepEqual(codes.at(-1), { sku: 'PIS-001', category: 'Piso' });
  assert.equal(calls.length, 2);
});

test('an archived reference is not offered, but a room that has it can still read it', async t => {
  const row = (n, more = {}, data = {}) => ({ batch_id: 'batch', source_row: n, request_id: null, archived_at: null, ...more,
    product_data: { ID_Producto: `R-${n}`, Nombre_Comercial: `Ref ${n}`, Categoria: 'Piso', Espacio_Principal: 'Todos', ...data } });
  server(t, { '/catalog_import_staging?': [row(1), row(2, { archived_at: '2026-12-28' }, { Categoria: 'Puertas' }),
    row(3, { request_id }, { Espacio_Principal: 'Cocina', Espacios: ['Cocina', 'Sala'] })], '/catalog_image_import_staging?': [], '/catalog_reference_prices?': [] });
  const edits = Object.fromEntries([1, 3].map(n => ['batch:' + n, { name: 'Borrador', category: 'Piso', material: '', finish: '', dimensions: '', prices: [], revision: 1 }]));
  const load = async filters => catalogPreview('https://archive.example.supabase.co', secret, '', 0, edits, filters, 'https://archive.example.supabase.co');
  const offered = await load({ fresh: '1' });
  // El borrador privado cambia la importada; la creada en la app es de todo el equipo.
  assert.deepEqual(offered.items.map(i => i.name), ['Borrador', 'Ref 3']);
  assert.deepEqual(offered.facets.category, ['Piso']);
  assert.deepEqual([offered.items[0].created, offered.items[1].created], [undefined, true]);
  assert.deepEqual((await load({ archived: 'only' })).items.map(i => [i.sku, i.archived]), [['R-2', true]]);
  assert.deepEqual((await load({ archived: 'include' })).items.map(i => [i.sku, !!i.archived]), [['R-1', false], ['R-2', true], ['R-3', false]]);
  for (const [space, skus] of [['Sala', ['R-1', 'R-3']], ['Cocina', ['R-1', 'R-3']], ['Baño', ['R-1']]])
    assert.deepEqual((await load({ space })).items.map(i => i.sku), skus);
});
