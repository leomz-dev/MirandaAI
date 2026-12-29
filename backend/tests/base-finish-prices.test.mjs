import test from 'node:test';
import assert from 'node:assert/strict';
import { adminService } from '../src/admin.ts';
import { areaFinish, baseFinishes, ceilingFinish, wallFinish } from '../src/general-prices.ts';
import { ceilingOptions, floorTypes, wallOptions } from '../src/project-scope.ts';

const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', origin = 'https://example.supabase.co';
const admin = adminService(origin, 'sb_secret_test', origin);
const price = (more = {}) => ({ item: 'muros', finish: 'estucado_liso', amount_cop: '31000', valid_from: '2027-01-01', valid_until: '2028-01-01', ...more });
const key = f => `${f.item}:${f.finish}`;

test('every base finish the quotation can charge has a place to set its price', () => {
  const chosen = [...wallOptions.map(o => wallFinish({ wall: o.id })), ...ceilingOptions.map(o => ceilingFinish({ ceiling: o.id }))].filter(Boolean);
  const materials = [...floorTypes.map(t => t.label), 'Madera', null];
  const byArea = [...chosen, areaFinish('pintura'), ...materials.flatMap(m => [areaFinish('piso', m), areaFinish('enchape', m)])];
  const listed = type => new Set(baseFinishes(type).map(key));
  assert.deepEqual(listed('remodelacion'), new Set(chosen.map(key)));
  assert.deepEqual(listed('obra_gris'), new Set(byArea.map(key)));
  for (const type of ['remodelacion', 'obra_gris']) {
    const names = baseFinishes(type).map(f => `${f.heading}: ${f.label}`);
    assert.equal(new Set(names).size, names.length);
  }
});

test('base finish prices are read and saved for one city and one area', async t => {
  const api = t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'ok', version: 'v2', prices: [price()] }));
  assert.deepEqual(await admin.baseFinishPrices(actor, 'Cali', null), { version: 'v2', prices: [price()] });
  assert.match(String(api.mock.calls[0].arguments[0]), /rpc\/get_base_finish_prices$/);
  assert.deepEqual(JSON.parse(api.mock.calls[0].arguments[1].body), { p_actor_id: actor, p_city: 'Cali', p_area_m2: null });
  const next = [price({ item: 'piso', finish: 'porcelanato', test: true }), price()];
  assert.deepEqual(await admin.publishBaseFinishPrices(actor, 'Cali', 55.5, 'v1', next), { version: 'v2', prices: [price()] });
  assert.match(String(api.mock.calls[1].arguments[0]), /rpc\/publish_base_finish_prices$/);
  assert.deepEqual(JSON.parse(api.mock.calls[1].arguments[1].body), { p_actor_id: actor, p_city: 'Cali', p_area_m2: 55.5, p_expected_version: 'v1', p_prices: next });
});

test('base finish prices that cannot be quoted never reach the database', async t => {
  const api = t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'ok' }));
  const code = { status: 400, code: 'INVALID_BASE_FINISH_PRICES' };
  for (const prices of [null, 'x', [null], [price({ amount_cop: '0' })], [price({ amount_cop: '' })], [price({ item: 'techo' })], [price({ finish: 'A b' })],
    [price({ valid_until: '2027-01-01' })], [price({ valid_from: '2027-02-30' })], [price({ test: 'si' })], [price(), price({ amount_cop: '5' })]])
    await assert.rejects(admin.publishBaseFinishPrices(actor, 'Cali', 55, 'v1', prices), code);
  // El piso de una remodelación se cobra por su referencia.
  await assert.rejects(admin.publishBaseFinishPrices(actor, 'Cali', null, 'v1', [price({ item: 'piso', finish: 'ceramica' })]), code);
  await assert.rejects(admin.publishBaseFinishPrices(actor, 'Cali', null, undefined, []), code);
  for (const [city, area] of [['', null], [' ', null], [null, null], ['x'.repeat(81), null], ['Cali', 0], ['Cali', -1], ['Cali', 1000], ['Cali', NaN], ['Cali', '55'], ['Cali', undefined]])
    await assert.rejects(admin.baseFinishPrices(actor, city, area), code);
  assert.equal(api.mock.callCount(), 0);
});

test('each refusal of the database reaches the base finish editor with its reason', async t => {
  const api = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  for (const [status, http, code] of [['forbidden', 403, 'ADMIN_REQUIRED'], ['not_found', 404, 'AREA_NOT_FOUND'], ['version_conflict', 409, 'CATALOG_PRICES_CONFLICT'],
    ['price_overlap', 400, 'INVALID_BASE_FINISH_PRICES'], ['invalid_price', 400, 'INVALID_BASE_FINISH_PRICES'], ['otro', 503, 'ADMIN_BACKEND_UNAVAILABLE']]) {
    api.mock.mockImplementation(async () => Response.json({ status }));
    await assert.rejects(admin.publishBaseFinishPrices(actor, 'Cali', 55, 'v1', [price()]), { status: http, code });
  }
  api.mock.mockImplementation(async () => Response.json({}, { status: 500 }));
  await assert.rejects(admin.baseFinishPrices(actor, 'Cali', null), { status: 503, code: 'ADMIN_BACKEND_UNAVAILABLE' });
});
