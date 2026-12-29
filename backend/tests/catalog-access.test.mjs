import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.ts';

const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const product = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const visit = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const config = {
  url: 'http://127.0.0.1:54321',
  key: 'sb_publishable_fixture',
  catalogMode: 'staging_review',
};

function request(role, method, route, body, services) {
  const url = new URL('/api/v1/' + route, 'http://local');
  const req = new Request(url, {
    method,
    headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return handleApi(req, url.pathname.split('/').slice(3), config, {
    ...services,
    async fetcher(input, init) {
      const upstream = new Request(input, init);
      assert.equal(upstream.headers.get('Authorization'), 'Bearer fixture');
      assert.equal(upstream.method, 'GET');
      const { pathname, searchParams } = new URL(upstream.url);
      if (pathname === '/auth/v1/user') return Response.json({ id: actor });
      if (pathname === '/rest/v1/rpc/current_user_role') return Response.json(role);
      if (pathname === '/rest/v1/project_visits') {
        assert.equal(searchParams.get('id'), 'eq.' + visit);
        return Response.json([{ id: visit, owner_id: actor }]);
      }
      assert.fail('Unexpected upstream request: ' + pathname);
    },
  });
}

const draft = { name: 'Piso', category: 'Piso', revision: 0, prices: [] };
const privateDraft = { expected_revision: 0, payload: draft };
const reference = visit + ':5';
const priceChange = { id: reference, expected_version: 'v1', prices: [] };
const publication = { owner_id: actor, product_id: product, expected_revision: 1 };

for (const [method, route, body, expectedArgs] of [
  ['POST', 'catalog/product-drafts', { id: product, draft }, [product, draft, actor]],
  ['GET', 'drafts/catalog_product/' + product, undefined, [actor, 'catalog_product', product]],
  ['POST', 'drafts/catalog_product/' + product, privateDraft, [actor, 'catalog_product', product, privateDraft]],
  ['GET', 'admin/catalog/candidates', undefined, [actor, 0]],
  ['POST', 'admin/catalog/publish', publication, [actor, actor, product, 1]],
  ['GET', 'admin/catalog/prices?id=' + reference, undefined, [actor, reference]],
  ['POST', 'admin/catalog/prices', priceChange, [actor, reference, 'v1', []]],
  ['GET', 'admin/catalog/base-finishes?city=Cali', undefined, [actor, 'Cali', null]],
  ['GET', 'admin/catalog/base-finishes?city=Cali&area=55.5', undefined, [actor, 'Cali', 55.5]],
  ['POST', 'admin/catalog/base-finishes', { city: 'Cali', area_m2: 55, expected_version: 'v1', prices: [] }, [actor, 'Cali', 55, 'v1', []]],
  ['GET', 'admin/catalog/references', undefined, []],
  ['GET', 'admin/catalog/references?id=' + reference, undefined, [actor, reference]],
  ['POST', 'admin/catalog/references', { request_id: product }, [actor, { request_id: product }]],
  ['POST', 'admin/catalog/references/archive', { id: reference, archived: true }, [actor, reference, true]],
  ['POST', 'admin/catalog/references/photo', { mime_type: 'image/png' }, [actor, { mime_type: 'image/png' }]],
]) {
  test(method + ' ' + route + ' requires an administrator before invoking catalog services', async t => {
    const invoke = t.mock.fn(async () => ({ status: 'ok' }));
    const services = {
      catalogSave: invoke,
      privateDrafts: { get: invoke, save: invoke },
      references: { form: invoke, get: invoke, save: invoke, setArchived: invoke, upload: invoke },
      admin: { listCatalogDrafts: invoke, publishCatalogDraft: invoke, referencePrices: invoke, publishReferencePrices: invoke,
        baseFinishPrices: invoke, publishBaseFinishPrices: invoke },
    };

    const denied = await request('asesor', method, route, body, services);
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error.code, 'ADMIN_REQUIRED');
    assert.equal(invoke.mock.callCount(), 0);

    const allowed = await request('administrador', method, route, body, services);
    assert.equal(allowed.status, 200);
    assert.equal(invoke.mock.callCount(), 1);
    assert.deepEqual(invoke.mock.calls[0].arguments, expectedArgs);
  });
}

for (const [role, expectedOwner] of [['asesor', null], ['administrador', actor]]) {
  test('staging catalog for ' + role + ' uses the correct private draft scope', async t => {
    const catalogPreview = t.mock.fn(async (_q, _offset, owner) => ({
      items: [{ name: owner === null ? 'Piso' : 'Edición privada' }],
    }));
    const res = await request(role, 'GET', 'catalog/products?space=Cocina', undefined, { catalogPreview });
    assert.equal(res.status, 200);
    assert.equal(catalogPreview.mock.callCount(), 1);
    const [, , owner, filters] = catalogPreview.mock.calls[0].arguments;
    assert.equal(owner, expectedOwner);
    assert.equal(filters.space, 'Cocina');
    assert.equal((await res.json()).items[0].name, expectedOwner === null ? 'Piso' : 'Edición privada');
    // Al configurar un ambiente nadie ve ediciones privadas: la cotización no las usa.
    await request(role, 'GET', 'catalog/products?view=room', undefined, { catalogPreview });
    assert.equal(catalogPreview.mock.calls[1].arguments[2], null);
  });
}

test('only an administrator lists archived references, and rooms can still read theirs', async t => {
  const catalogPreview = t.mock.fn(async () => ({ items: [] }));
  const filters = async (role, query) => {
    const res = await request(role, 'GET', 'catalog/products?' + query, undefined, { catalogPreview });
    return res.status === 200 ? catalogPreview.mock.calls.at(-1).arguments[3] : res.status;
  };
  assert.equal(await filters('asesor', 'archived=only'), 403);
  assert.equal(await filters('administrador', 'archived=todo'), 400);
  assert.equal((await filters('administrador', 'archived=only')).archived, 'only');
  assert.equal((await filters('asesor', 'view=room&archived=include')).archived, 'include');
  // Sin pedirlo no aparecen, y un asesor no puede saltarse la copia en memoria.
  assert.equal('archived' in await filters('asesor', 'fresh=1'), false);
  assert.equal('fresh' in await filters('asesor', 'fresh=1'), false);
  assert.equal((await filters('administrador', 'fresh=1')).fresh, '1');
});

test('advisors can read and save image plans for their own visits', async t => {
  const get = t.mock.fn(async () => ({ record: null }));
  const save = t.mock.fn(async () => ({ revision: 1 }));
  const services = { privateDrafts: { get, save } };
  const route = 'drafts/image_plan/' + visit;
  const input = { expected_revision: 0, payload: { instructions: 'Cocina', references: [] } };

  assert.equal((await request('asesor', 'GET', route, undefined, services)).status, 200);
  assert.deepEqual(get.mock.calls[0].arguments, [actor, 'image_plan', visit]);
  assert.equal((await request('asesor', 'POST', route, input, services)).status, 200);
  assert.deepEqual(save.mock.calls[0].arguments, [actor, 'image_plan', visit, input]);
});
