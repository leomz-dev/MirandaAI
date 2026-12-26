import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedSupabaseOrigin,
  resolveCatalogMode,
  loadBackendRuntimeConfig,
} from '../src/config.ts';
import { catalogService } from '../src/catalog.ts';
import { handleApi } from '../src/api.ts';
import { validRoomConfiguration, roomService } from '../src/room-configuration.ts';
import { privateDraftService } from '../src/private-drafts.ts';

const owner = '00000000-0000-4000-8000-000000000001';
const room = '82000000-0000-4000-8000-000000000001';
const canonicalProductId = '84000000-0000-4000-8000-000000000001';

test('origin validation supports custom staging/prod origin and loopback while blocking untrusted hosts', () => {
  assert.equal(isAllowedSupabaseOrigin('https://dev.example.supabase.co', 'https://dev.example.supabase.co'), true);
  assert.equal(isAllowedSupabaseOrigin('http://127.0.0.1:54321'), true);
  assert.equal(isAllowedSupabaseOrigin('https://other.supabase.co', 'https://dev.example.supabase.co'), false);
  assert.equal(isAllowedSupabaseOrigin('http://evil.example.com'), false);
  assert.equal(
    isAllowedSupabaseOrigin('https://prod-miranda.supabase.co', 'https://prod-miranda.supabase.co'),
    true,
  );
  assert.equal(
    isAllowedSupabaseOrigin('https://development.example.test', 'https://prod-miranda.supabase.co'),
    false,
  );
});

test('catalog mode resolution works identically in production when MIRANDA_CATALOG_MODE or MIRANDA_CATALOG_ENABLED is set', () => {
  assert.equal(resolveCatalogMode({ NODE_ENV: 'production' }), 'disabled');
  assert.equal(resolveCatalogMode({ NODE_ENV: 'production', MIRANDA_CATALOG_ENABLED: 'true' }), 'published');
  assert.equal(resolveCatalogMode({ NODE_ENV: 'production', MIRANDA_CATALOG_MODE: 'published' }), 'published');
  assert.equal(resolveCatalogMode({ NODE_ENV: 'production', MIRANDA_CATALOG_MODE: 'staging_review' }), 'staging_review');
  assert.equal(resolveCatalogMode({ NODE_ENV: 'development' }), 'staging_review');
  assert.equal(resolveCatalogMode({ NODE_ENV: 'development', MIRANDA_CATALOG_MODE: 'published' }), 'published');
  assert.equal(resolveCatalogMode({ NODE_ENV: 'development', MIRANDA_CATALOG_MODE: 'disabled' }), 'disabled');
});

test('runtime config reads secrets from process env without filesystem reads', async () => {
  const cfg = await loadBackendRuntimeConfig({
    NODE_ENV: 'production',
    NEXT_PUBLIC_SUPABASE_URL: 'https://prod-miranda.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_prod_key',
    SUPABASE_SECRET_KEY: 'sb_secret_prod_key',
    MIRANDA_SUPABASE_ORIGIN: 'https://prod-miranda.supabase.co',
    MIRANDA_CATALOG_MODE: 'published',
    MIRANDA_ROOM_CONFIGURATION: 'true',
    MIRANDA_QUOTATIONS: 'true',
  });
  assert.equal(cfg.secretKey, 'sb_secret_prod_key');
  assert.equal(cfg.allowedOrigin, 'https://prod-miranda.supabase.co');
  assert.equal(cfg.catalogMode, 'published');
  assert.equal(cfg.roomConfigurationEnabled, true);
  assert.equal(cfg.quotationsEnabled, true);
});

test('canonical catalogService queries SQL search RPC and formats facets, prices and signed images', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith('/rest/v1/rpc/search_scoped_catalog')) {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(new Set(body.p_categories), new Set(['Piso','Pisos','Piso y Pared']));
      assert.deepEqual(body.p_spaces, []);
      assert.equal(body.p_limit, 25);
      return Response.json({
        total: 1,
        next_offset: null,
        facets: { category: ['Pisos'], material: ['Porcelanato'], finish: ['Mate'] },
        items: [
          {
            id: canonicalProductId,
            sku: 'PIS-001',
            name: 'Porcelanato Beige',
            category: 'Pisos',
            material: 'Porcelanato',
            finish: 'Mate',
            dimensions: '60x120',
            unit: 'm2',
            description: '',
            prices: [{ city: 'Bogotá', unit: 'm2', amount_cop: '95000', valid_from: '2026-01-01', valid_until: '2028-01-01', is_test: true }],
            image_keys: ['products/pis-001.jpg'],
          },
        ],
      });
    }
    if (u.includes('/storage/v1/object/sign/')) {
      return Response.json([{ path: 'products/pis-001.jpg', signedURL: '/object/sign/signed-pis-001.jpg' }]);
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };
  try {
    const service = catalogService('https://prod-miranda.supabase.co', 'sb_secret_fixture', {
      allowedOrigin: 'https://prod-miranda.supabase.co',
    });
    const res = await service.search('Beige', 0, { category: 'Pisos' });
    assert.equal(res.mode, 'published');
    assert.equal(res.total, 1);
    assert.equal(res.items[0].id, canonicalProductId);
    assert.equal(res.items[0].unit, 'm2');
    assert.equal(res.items[0].prices[0].amount_cop, '95000');
    // El editor recibe la fecha final excluida; la tarifa que se muestra, el último día incluido.
    const price = { city: 'Bogotá', unit: 'm2', amount_cop: '95000', valid_from: '2026-01-01' };
    assert.deepEqual(res.items[0].prices, [{ ...price, valid_until: '2028-01-01' }]);
    assert.deepEqual(res.items[0].rates, [{ ...price, valid_until: '2027-12-31', test: true }]);
    assert.equal(res.items[0].images[0].url, 'https://prod-miranda.supabase.co/storage/v1/object/sign/signed-pis-001.jpg');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('handleApi exposes catalog_mode in capabilities and serves catalogSearch cleanly', async () => {
  const caps = await handleApi(
    new Request('http://localhost/api/v1/capabilities'),
    ['capabilities'],
    { url: 'http://127.0.0.1:54321', key: 'sb_publishable_test', catalogMode: 'published' },
    { catalogSearch: async () => ({ mode: 'published', items: [], facets: {}, total: 0, next_offset: null }) },
  );
  const body = await caps.json();
  assert.equal(body.catalog, true);
  assert.equal(body.catalog_mode, 'published');

  const res = await handleApi(
    new Request('http://localhost/api/v1/catalog/products?q=piso&category=Pisos', {
      headers: { Authorization: 'Bearer tok' },
    }),
    ['catalog', 'products'],
    { url: 'http://127.0.0.1:54321', key: 'sb_publishable_test', catalogMode: 'published' },
    {
      fetcher: async (u) => Response.json(String(u).endsWith('/rpc/current_user_role') ? 'asesor' : String(u).includes('/auth/') ? { id: owner } : []),
      catalogSearch: async (q, offset, filters) => ({
        mode: 'published',
        q,
        offset,
        category: filters?.category,
        items: [],
        next_offset: null,
      }),
    },
  );
  assert.equal(res.status, 200);
  const searchJson = await res.json();
  assert.equal(searchJson.mode, 'published');
  assert.equal(searchJson.category, 'Pisos');
});

test('distributed budget rejects an authenticated request with Retry-After', async () => {
  const res = await handleApi(
    new Request('http://localhost/api/v1/catalog/products', { headers: { Authorization: 'Bearer token' } }),
    ['catalog', 'products'],
    { url: 'http://127.0.0.1:54321', key: 'sb_publishable_test', catalogMode: 'published' },
    {
      fetcher: async () => Response.json({ id: owner }),
      rateLimit: async (actor, bucket, limit, seconds) => {
        assert.equal(actor, owner);
        assert.equal(bucket, 'read');
        assert.equal(limit, 60);
        assert.equal(seconds, 60);
        return { allowed: false, retryAfter: 17 };
      },
    },
  );
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('Retry-After'), '17');
  assert.equal((await res.json()).error.code, 'RATE_LIMITED');
});

test('health checks Auth and database connectivity without a user token', async () => {
  const calls = [];
  const config = { url: 'http://127.0.0.1:54321', key: 'sb_publishable_test', healthKey: 'sb_secret_test' };
  const healthy = await handleApi(new Request('http://localhost/api/v1/health'), ['health'], config, {
    fetcher: async (url) => { calls.push(String(url)); return new Response('', { status: 200 }); },
  });
  assert.equal(healthy.status, 200);
  assert.equal(calls.length, 2);
  assert.ok(calls.some(url => url.includes('/rest/v1/catalog_products')));
  const degraded = await handleApi(new Request('http://localhost/api/v1/health'), ['health'], config, {
    fetcher: async (url) => new Response('', { status: String(url).includes('/rest/') ? 503 : 200 }),
  });
  assert.equal(degraded.status, 503);
  assert.deepEqual(await degraded.json(), { status: 'degraded' });
});

test('roomService and privateDraftService accept canonical product UUIDs', async () => {
  const canonicalDraft = {
    expected_revision: 0,
    source_revision: 1,
    expected_project_revision: 1,
    selection: [{ product_id: canonicalProductId, quantity: '4.5', unit: 'm2', target: 'piso' }],
    photo_key: null,
    render_id: null,
  };
  assert.equal(validRoomConfiguration(canonicalDraft), true);

  const original = globalThis.fetch;
  const fetchedUrls = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    fetchedUrls.push(u);
    if (u.includes('/rest/v1/catalog_products')) {
      return Response.json([{ id: canonicalProductId, sku: 'PIS-001', name: 'Piso laminado' }]);
    }
    if (u.includes('/rest/v1/project_visits')) return Response.json([{ project_id: '10000000-0000-4000-8000-000000000001' }]);
    if (u.includes('/rest/v1/projects')) return Response.json([{ revision: 1, city: 'Bogotá', execution_date: '2026-06-01' }]);
    if (u.includes('/rest/v1/rpc/save_room_configuration_draft')) {
      const args = JSON.parse(String(init?.body));
      assert.equal(args.p_snapshot.selection[0].approval, 'approved');
      assert.equal(args.p_snapshot.selection[0].sku, 'PIS-001');
      return Response.json({ status: 'saved', record: { revision: 1, source_revision: 1, snapshot: args.p_snapshot } });
    }
    if (u.includes('/rest/v1/rpc/save_workspace_private_draft')) {
      const args = JSON.parse(String(init?.body));
      return Response.json({ status: 'saved', record: { revision: 1, payload: args.p_payload } });
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };
  try {
    const rooms = roomService('http://127.0.0.1:54321', 'sb_secret_fixture');
    const savedRoom = await rooms.save(owner, room, canonicalDraft);
    assert.equal(savedRoom.status, 'saved');
    assert.ok(!fetchedUrls.some((u) => u.includes('catalog_import_staging')));

    const drafts = privateDraftService('http://127.0.0.1:54321', 'sb_secret_fixture');
    const savedCatalogDraft = await drafts.saveCatalog(owner, canonicalProductId, {
      revision: 0,
      name: 'Piso editado',
      category: 'Pisos',
      material: 'Madera',
      finish: 'Mate',
      dimensions: '60x60',
      prices: [],
    });
    assert.equal(savedCatalogDraft.revision, 1);
  } finally {
    globalThis.fetch = original;
  }
});
