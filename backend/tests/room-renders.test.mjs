import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { handleApi } from '../src/api.ts';
import { openaiRenderProvider, renderSize, usageCostMicros, RenderProviderError } from '../src/openai-images.ts';
import { roomRenderService, roomRenderSettings, renderPrompt, MAX_PRODUCT_PHOTOS } from '../src/room-renders.ts';

const origin = 'http://localhost:54321';
const owner = '00000000-0000-4000-8000-000000000001';
const room = '91000000-0000-4000-8000-000000000001';
const batch = '90000000-0000-4000-8000-000000000001';
const photo = `${owner}/${room}/94000000-0000-4000-8000-000000000001.jpg`;
const key = '93000000-0000-4000-8000-000000000001';
const renderId = '95000000-0000-4000-8000-000000000001';
const picture = (width, height) => sharp({ create: { width, height, channels: 3, background: '#aaaaaa' } }).jpeg().toBuffer();
const unitId = '97000000-0000-4000-8000-000000000001';
const viewId = '98000000-0000-4000-8000-000000000001';
const viewKey = `${unitId}/${viewId}.jpg`;
const input = { photo_key: photo, configuration_revision: 3, instructions: 'Luz cálida' };

/** Supabase simulado: registra cada escritura y permite cambiar respuestas puntuales. */
async function setup(t, { provider, selection, finishes, view = {}, unit = {}, corrupt = false, reserve = { status: 'reserved', id: renderId }, uploadFailures = 0, downloadFailures = 0, rows = [], images, spent = 0 } = {}) {
  const calls = { finish: [], upload: [], reserve: [], tasks: [], provider: [], download: [] };
  const bytes = await picture(1200, 900);
  const lines = selection ?? [
    { product_id: `${batch}:1`, name: 'Grifo negro', target: 'Lavamanos', unit: 'unit', quantity: '2' },
    { product_id: `${batch}:2`, name: 'Porcelanato gris', target: 'Piso', unit: 'm2', quantity: '9' },
  ];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const u = decodeURIComponent(String(url)).replaceAll('+', ' ');
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    if (u.includes('/project_visits?')) return Response.json([{ name: 'Baño social', space: 'Baño', width: '2', length: '3', wall_height: '2.4', project_id: '96000000-0000-4000-8000-000000000001' }]);
    if (u.includes('/projects?')) return Response.json([{ builder_unit_id: unitId }]);
    if (u.includes('/builder_plan_views?')) return Response.json(view ? [{ unit_id: unitId, zone_label: ' baño social', plan_path: 'plan.webp', storage_key: viewKey, ...view }] : []);
    if (u.includes('/builder_project_units?')) return Response.json([{ plan_path: 'plan.webp', ...unit }]);
    if (u.includes('/room_configuration_drafts?')) return Response.json([{ revision: 3, snapshot: { selection: lines, finishes } }]);
    if (u.includes('/catalog_import_staging?')) return Response.json(lines.map((l, i) => ({ batch_id: batch, source_row: i + 1,
      product_data: { Nombre_Comercial: l.name, Material: 'M' + i, Archivo_Foto: `p${i + 1}.jpg`, Accion_IA: l.target === 'Piso' ? 'Reemplazar_Superficie' : 'Sustituir_Objeto' } })));
    if (u.includes('/catalog_products?')) return Response.json(lines.map(l => ({ id: l.product_id, category: 'Pisos', material: 'Laminado' })));
    if (u.includes('/image_assets?')) return Response.json(lines.map(l => ({ product_id: l.product_id, storage_key: 'pub/a.jpg' })));
    if (u.includes('/catalog_image_import_staging?')) return Response.json(images ?? lines.map((_, i) => ({ source_filename: `p${i + 1}.jpg`, storage_key: `cat/p${i + 1}.jpg`, match_status: 'matched', duplicate_content: false })));
    if (u.endsWith('/rpc/reserve_room_render')) { calls.reserve.push(body); return Response.json(reserve); }
    if (u.endsWith('/rpc/finish_room_render')) { calls.finish.push(body); return Response.json({ status: 'finished' }); }
    if (u.endsWith('/rpc/room_render_spend')) return Response.json(spent);
    if (u.includes('/room_renders?')) return Response.json(rows);
    if (u.includes('/object/sign/')) return Response.json(body.paths.map(path => ({ path, signedURL: '/signed/' + path })));
    if (u.includes('/object/authenticated/room-draft') && downloadFailures-- > 0) throw new TypeError('fetch failed');
    if (u.includes('/object/authenticated/')) { calls.download.push(u); return new Response(corrupt && calls.download.length === 1 ? bytes.subarray(0, 300) : bytes); }
    if (u.includes('/object/room-renders/')) {
      calls.upload.push(u);
      return calls.upload.length <= uploadFailures ? new Response('', { status: 500 }) : Response.json({});
    }
    throw new Error('Unexpected ' + u);
  });
  const service = roomRenderService({ origin, secret: 'sb_secret_test', model: 'm', budgetMicros: 9e6, reserveMicros: 150000,
    defer: task => calls.tasks.push(task),
    provider: provider === null ? undefined : async args => {
      calls.provider.push(args);
      if (provider) return provider(args);
      return { bytes: new Uint8Array(await picture(64, 48)), usage: { input_tokens: 1100, output_tokens: 158, input_tokens_details: { text_tokens: 100, image_tokens: 1000 } } };
    } });
  return { service, calls, run: async () => { for (const task of calls.tasks) await task(); } };
}

test('a render sends the room first, then product photos by priority, and records its real cost', async t => {
  const { service, calls, run } = await setup(t, { finishes: { ceiling: 'drywall_liso' } });
  assert.deepEqual(await service.start(owner, room, input, key), { id: renderId, status: 'processing' });
  assert.equal(calls.provider.length, 0, 'the answer does not wait for the provider');
  assert.equal(calls.reserve[0].p_reserved_micros, 150000);
  await run();
  const [sent] = calls.provider;
  assert.equal(sent.images.length, 3);
  assert.equal(sent.size, renderSize(1200, 900));
  assert.match(sent.prompt, /Lavamanos: Grifo negro\. 2 units\..*image 2/);
  assert.match(sent.prompt, /Piso: Porcelanato gris\..*image 3/);
  assert.match(sent.prompt, /flat, seamless drywall ceiling/);
  assert.match(sent.prompt, /Luz cálida/);
  assert.deepEqual(calls.finish.map(f => [f.p_storage_key, f.p_error_code, f.p_cost_micros]),
    [[`${owner}/${room}/${renderId}.jpg`, null, 100 * 5 + 1000 * 8 + 158 * 30]]);
});

test('a render can start from a bare view built from the floor plan', async t => {
  const { service, calls, run } = await setup(t);
  await service.start(owner, room, { view_id: viewId, configuration_revision: 3, instructions: '' }, key);
  const request = calls.reserve[0].p_request;
  assert.deepEqual([request.view_id, request.view_key, request.photo_key], [viewId, viewKey, undefined]);
  assert.equal(request.room.project_id, undefined);
  await run();
  assert.equal(calls.download[0], `${origin}/storage/v1/object/authenticated/builder-views/${viewKey}`);
  const { prompt } = calls.provider[0];
  assert.match(prompt, /computer-generated view of an unfinished apartment room/);
  assert.match(prompt, /not listed stay as raw concrete/);
  // En la primera prueba real apareció una ventana dentro de la ducha que el plano no tiene.
  assert.match(prompt, /Never cut a new window, doorway or opening into a wall that image 1 shows solid; a listed door or window goes in an opening/);
  assert.doesNotMatch(prompt, /real photograph of a room that is going|keep their model, color and place/);
  assert.match(prompt, /Keep the camera position/);
  assert.equal(calls.finish[0].p_error_code, null);
});

test('an unreadable start image is explained by its kind and costs nothing', async t => {
  for (const [name, body, code] of [
    ['view', { view_id: viewId, configuration_revision: 3, instructions: '' }, 'PLAN_VIEW_UNREADABLE'],
    ['photo', input, 'INVALID_ROOM_PHOTO'],
  ]) await t.test(name, async t => {
    const { service, calls, run } = await setup(t, { corrupt: true });
    await service.start(owner, room, body, key);
    await run();
    assert.equal(calls.provider.length, 0);
    assert.deepEqual([calls.finish[0].p_error_code, calls.finish[0].p_cost_micros], [code, 0]);
  });
});

test('a plan view only works for its own zone, unit and current plan', async t => {
  const body = { view_id: viewId, configuration_revision: 3, instructions: '' };
  for (const [name, options, sent, code] of [
    ['unknown view', { view: null }, body, 'INVALID_PLAN_VIEW'],
    ['another unit', { view: { unit_id: viewId } }, body, 'INVALID_PLAN_VIEW'],
    ['another zone', { view: { zone_label: 'Cocina' } }, body, 'INVALID_PLAN_VIEW'],
    ['replaced plan', { unit: { plan_path: 'new.webp' } }, body, 'INVALID_PLAN_VIEW'],
    ['photo and view', {}, { ...body, photo_key: photo }, 'INVALID_RENDER_REQUEST'],
    ['bad id', {}, { ...body, view_id: 'x' }, 'INVALID_RENDER_REQUEST'],
    ['neither', {}, { configuration_revision: 3, instructions: '' }, 'INVALID_RENDER_REQUEST'],
  ]) await t.test(name, async t => {
    const { service, calls } = await setup(t, options);
    await assert.rejects(service.start(owner, room, sent, key), e => e.code === code);
    assert.equal(calls.reserve.length, 0);
  });
});

test('only the most relevant product photos are sent and doubtful ones stay as text', async t => {
  const selection = Array.from({ length: 9 }, (_, i) => ({ product_id: `${batch}:${i + 1}`, name: 'P' + i, target: i === 8 ? 'Piso' : 'Muebles', unit: 'unit', quantity: '1' }));
  const images = selection.map((_, i) => ({ source_filename: `p${i + 1}.jpg`, storage_key: `cat/p${i + 1}.jpg`, match_status: i === 0 ? 'ambiguous' : 'matched', duplicate_content: i === 1 }));
  const { service, calls, run } = await setup(t, { selection, images });
  await service.start(owner, room, input, key);
  await run();
  const { prompt, images: sent } = calls.provider[0];
  assert.equal(sent.length, 1 + MAX_PRODUCT_PHOTOS);
  assert.match(prompt, /Piso: P8.*image 7/, 'the floor keeps its photo even when it is listed last');
  assert.doesNotMatch(prompt.split('\n').find(l => l.includes('P6')), /shown in image/, 'beyond the limit only the description is sent');
  assert.doesNotMatch(prompt.split('\n').find(l => l.includes('P0')), /shown in image/);
  assert.match(prompt.split('\n').find(l => l.includes('P1')), /shape shown in image 2, but use the color/);
});

test('the prompt keeps the tone of each material and the fixtures nobody chose', () => {
  const prompt = renderPrompt({ name: 'Baño principal', space: 'Baño' }, [
    { name: 'Piso gris oscuro', target: 'Piso', units: null, surface: true, details: '', photo: 'a.jpg', photo_bucket: 'x', design_only: false },
  ], {}, '');
  assert.match(prompt, /dark material must stay as dark as in its reference/);
  assert.match(prompt, /Every window, door, opening and ventilation grille.*stays visible and uncovered/);
  assert.match(prompt, /Showers, taps, valves.*not listed keep their model, color and place/);
});

test('published products send their approved photo', async t => {
  const { service, calls, run } = await setup(t, { selection: [{ product_id: '84000000-0000-4000-8000-000000000001', name: 'Roble', target: 'Piso', unit: 'm2', quantity: '9' }] });
  await service.start(owner, room, input, key);
  await run();
  assert.equal(calls.provider[0].images.length, 2);
  assert.match(calls.provider[0].prompt, /Piso: Roble\..*Material: Laminado.*exact appearance shown in image 2/);
});

test('failures charge only what the provider may have billed', async t => {
  for (const [error, code, cost] of [
    [new RenderProviderError('RENDER_NO_CREDIT', false), 'RENDER_NO_CREDIT', 0],
    [new RenderProviderError('RENDER_TIMEOUT', true), 'RENDER_TIMEOUT', 150000],
    [new Error('x'), 'RENDER_FAILED', 150000],
  ]) await t.test(code, async t => {
    const { service, calls, run } = await setup(t, { provider: async () => { throw error; } });
    await service.start(owner, room, input, key);
    await run();
    assert.equal(calls.provider.length, 1, 'a paid call is never retried');
    assert.deepEqual([calls.finish[0].p_error_code, calls.finish[0].p_cost_micros], [code, cost]);
  });
  for (const [downloadFailures, code, paid] of [[1, null, 1], [2, 'RENDER_STORAGE_UNAVAILABLE', 0]]) {
    await t.test(`photo download fails ${downloadFailures}x`, async t => {
      const { service, calls, run } = await setup(t, { downloadFailures });
      await service.start(owner, room, input, key);
      await run();
      assert.equal(calls.provider.length, paid);
      assert.equal(calls.finish[0].p_error_code, code);
      if (!paid) assert.equal(calls.finish[0].p_cost_micros, 0);
    });
  }
  await t.test('storage hiccup keeps the paid image', async t => {
    const { service, calls, run } = await setup(t, { uploadFailures: 1 });
    await service.start(owner, room, input, key);
    await run();
    assert.equal(calls.provider.length, 1);
    assert.equal(calls.finish[0].p_error_code, null);
  });
  await t.test('storage down records the real cost', async t => {
    const { service, calls, run } = await setup(t, { uploadFailures: 9 });
    await service.start(owner, room, input, key);
    await run();
    assert.deepEqual([calls.finish[0].p_error_code, calls.finish[0].p_cost_micros], ['RENDER_STORAGE_UNAVAILABLE', 13240]);
  });
});

test('nothing is generated for invalid, stale, repeated or over-budget requests', async t => {
  const cases = [
    [{ provider: null }, input, 'RENDER_NOT_CONFIGURED'],
    [{}, { ...input, photo_key: photo.replace(owner, '00000000-0000-4000-8000-000000000002') }, 'INVALID_ROOM_PHOTO'],
    [{}, { ...input, photo_key: `${owner}/${room}/../x.jpg` }, 'INVALID_ROOM_PHOTO'],
    [{}, { ...input, configuration_revision: 2 }, 'ROOM_REVISION_CONFLICT'],
    [{}, { ...input, instructions: 'x'.repeat(2001) }, 'INVALID_RENDER_REQUEST'],
    [{ selection: [], finishes: { ceiling: 'sin_intervencion' } }, input, 'RENDER_NO_SELECTION'],
    [{ reserve: { status: 'budget_exhausted' } }, input, 'RENDER_BUDGET_EXHAUSTED'],
    [{ reserve: { status: 'busy' } }, input, 'RENDER_IN_PROGRESS'],
  ];
  for (const [options, body, code] of cases) await t.test(code, async t => {
    const { service, calls } = await setup(t, options);
    await assert.rejects(service.start(owner, room, body, key), e => e.code === code);
    assert.equal(calls.tasks.length, 0);
  });
  await t.test('replay', async t => {
    const { service, calls } = await setup(t, { reserve: { status: 'replayed', id: renderId } });
    assert.equal((await service.start(owner, room, input, key)).id, renderId);
    assert.equal(calls.tasks.length, 0);
  });
});

test('the list closes abandoned attempts and shows spending only to administrators', async t => {
  const request = { photo_key: photo, products: [{ target: 'Piso', name: 'Gris' }], instructions: '' };
  const { service } = await setup(t, { spent: 8_900_000, rows: [
    { id: '1', status: 'processing', request, created_at: new Date(Date.now() - 7 * 60000).toISOString() },
    { id: '2', status: 'succeeded', storage_key: 'k.jpg', request, created_at: new Date().toISOString() },
    { id: '3', status: 'succeeded', storage_key: 'v.jpg', request: { ...request, photo_key: undefined, view_key: viewKey }, created_at: new Date().toISOString() },
  ] });
  const mine = await service.list(owner, room, false);
  assert.equal(mine.budget, undefined);
  assert.equal(mine.budget_available, false);
  assert.deepEqual(mine.items.map(i => [i.status, i.error ?? null, i.url]), [['failed', 'RENDER_TIMEOUT', null], ['succeeded', null, `${origin}/storage/v1/signed/k.jpg`], ['succeeded', null, `${origin}/storage/v1/signed/v.jpg`]]);
  assert.deepEqual(mine.items.map(i => [i.from_plan, i.photo_url]), [[false, `${origin}/storage/v1/signed/${photo}`], [false, `${origin}/storage/v1/signed/${photo}`], [true, `${origin}/storage/v1/signed/${viewKey}`]]);
  assert.deepEqual((await service.list(owner, room, true)).budget, { spent_usd: 8.9, limit_usd: 9 });
});

test('the provider makes one call with the documented fields and never logs the key', async t => {
  const logs = [];
  t.mock.method(console, 'error', line => logs.push(line));
  const args = { images: [{ bytes: new Uint8Array([1]), mimeType: 'image/jpeg' }], prompt: 'p', ownerId: owner, size: '1536x1024' };
  let sent;
  const answer = (status, body) => openaiRenderProvider('sk-test-secret', { model: 'gpt-image-2.5-flare', quality: 'low', fetcher: async (url, init) => { sent = { url, init }; return Response.json(body, { status }); } });
  const ok = await answer(200, { data: [{ b64_json: Buffer.from('ok').toString('base64') }], usage: { input_tokens: 1 } })(args);
  assert.equal(Buffer.from(ok.bytes).toString(), 'ok');
  assert.equal(sent.url, 'https://api.openai.com/v1/images/edits');
  const form = Object.fromEntries([...sent.init.body.entries()].filter(([k]) => k !== 'image[]'));
  assert.deepEqual({ ...form, safety_identifier: undefined }, { model: 'gpt-image-2.5-flare', prompt: 'p', quality: 'low', size: '1536x1024', n: '1', output_format: 'jpeg', safety_identifier: undefined });
  assert.ok(!form.safety_identifier.includes(owner));
  for (const [status, code, expected, charged] of [
    [401, 'invalid_api_key', 'RENDER_KEY_REJECTED', false], [429, 'insufficient_quota', 'RENDER_NO_CREDIT', false],
    [400, 'billing_hard_limit_reached', 'RENDER_NO_CREDIT', false], [429, 'rate_limit_exceeded', 'RENDER_PROVIDER_BUSY', false],
    [403, '', 'RENDER_MODEL_FORBIDDEN', false], [400, 'moderation_blocked', 'RENDER_BLOCKED', true],
    [400, 'x', 'RENDER_REJECTED', false], [500, '', 'RENDER_PROVIDER_FAILED', true],
  ]) await assert.rejects(answer(status, { error: { code, message: 'sk-test-secret' } })(args), e => e.code === expected && e.charged === charged);
  assert.ok(!logs.join().includes('sk-test-secret'));
});

test('sizes keep the photo ratio within the limits of the provider', () => {
  for (const [w, h] of [[4000, 3000], [3000, 4000], [1, 1], [5000, 1000], [1000, 5000], [1920, 1080]]) {
    const [a, b] = renderSize(w, h).split('x').map(Number);
    assert.ok(a % 16 === 0 && b % 16 === 0 && a * b >= 655360 && a * b <= 8294400);
    assert.ok(a / b <= 3 && b / a <= 3);
    if (w / h <= 3 && h / w <= 3) assert.ok(Math.abs(a / b / (w / h) - 1) < 0.02);
  }
});

test('cost and settings fail on the safe side', () => {
  assert.equal(usageCostMicros(null), null);
  assert.equal(usageCostMicros({ input_tokens: 10, output_tokens: 1 }), 110);
  assert.deepEqual(roomRenderSettings({}), { apiKey: '', model: 'gpt-image-2.5-flare', quality: 'low', budgetMicros: 9e6, reserveMicros: 150000 });
  assert.equal(roomRenderSettings({ MIRANDA_RENDER_BUDGET_USD: 'diez' }).budgetMicros, 0);
  assert.equal(roomRenderSettings({ MIRANDA_RENDER_BUDGET_USD: '0' }).budgetMicros, 0);
  assert.doesNotMatch(renderPrompt({ name: 'X' }, [], { ceiling: 'sin_intervencion', tile_height: '2' }, ''), /ceiling\)|tile reaches|Additional/);
});

test('smooth stucco covers the walls that have no tile', async t => {
  const prompt = (products, finishes) => renderPrompt({ name: 'X' }, products, { wall: 'estucado_liso', ...finishes }, '');
  const tile = { target: 'Paredes', name: 'Enchape gris', details: '' };
  assert.match(prompt([]), /smooth, flat stucco without texture or joints, painted matte white, on every wall area not covered by a listed tile$/m);
  // El modelo sabe cuánto muro cubre un enchape parcial.
  const sized = (area) => renderPrompt({ name: 'X', width: '3', length: '3', wall_height: '2.4' }, [{ ...tile, area }], { wall: 'estucado_liso' }, '');
  assert.match(sized(7.2), /Paredes: Enchape gris\. covers only about 7\.2 of the 28\.8 m² of wall/);
  assert.doesNotMatch(sized(28.8), /covers only/);
  assert.match(prompt([{ target: 'Paredes', name: 'Pintura arena', details: '' }], { tile_height: '1.2' }), /in the color of the listed paint, on every wall area/m);
  assert.doesNotMatch(prompt([tile], { tile_height: '1.2' }), /above it the wall is smooth and painted white/);
  // Basta con el estucado para pedir un render, sin productos del catálogo.
  const { service, calls, run } = await setup(t, { selection: [], finishes: { wall: 'estucado_liso' } });
  await service.start(owner, room, input, key);
  await run();
  assert.equal(calls.provider[0].images.length, 1);
});

test('the API checks ownership, the attempt key and passes the current role', async () => {
  const seen = [];
  const call = (method, { owned = true, headers = {} } = {}) => handleApi(
    new Request('http://localhost/x', { method, headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json', ...headers }, ...(method === 'POST' ? { body: '{}' } : {}) }),
    ['rooms', room, 'renders'], { url: origin, key: 'sb_publishable_test' }, {
      renders: { list: async (...a) => { seen.push(a); return { items: [] }; }, start: async (...a) => { seen.push(a); return { id: renderId }; } },
      fetcher: async u => Response.json(u.endsWith('/user') ? { id: owner } : u.endsWith('current_user_role') ? 'asesor' : owned ? [{ id: room, owner_id: owner }] : []),
    });
  assert.equal((await call('GET', { owned: false })).status, 404);
  assert.equal((await call('POST')).status, 400);
  assert.equal(seen.length, 0);
  assert.equal((await call('GET')).status, 200);
  assert.equal((await call('POST', { headers: { 'Idempotency-Key': key } })).status, 202);
  assert.deepEqual(seen, [[owner, room, false], [owner, room, {}, key]]);
});
