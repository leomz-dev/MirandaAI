import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFPage } from 'pdf-lib';
import { advisorName, advisorOf, advisorPhone } from '../src/advisor.ts';
import { handleApi } from '../src/api.ts';
import { renderQuotationPdf } from '../src/pdf.ts';
import { computeQuotation, quotationService } from '../src/quotations.ts';

const owner = '00000000-0000-4000-8000-000000000001', project = '83000000-0000-4000-8000-000000000001';
const config = { url: 'http://127.0.0.1:54321', key: 'sb_publishable_local_test' };
const headers = { Authorization: 'Bearer fake-test-token', 'Content-Type': 'application/json', 'Idempotency-Key': project };

test('the name and phone are cleaned before reaching a client document', () => {
  assert.equal(advisorName('  Lina\n\u202e  Martínez  '), 'Lina Martínez');
  assert.equal(advisorName('a'.repeat(200)).length, 80);
  assert.equal(advisorName({ name: 'x' }), '');
  for (const value of ['3001234567', '+57 300 123 4567', '300-123-4567', '57 3001234567']) assert.equal(advisorPhone(value), '300 123 4567');
  assert.equal(advisorPhone('+34 612 345 678'), '+34 612 345 678');
  assert.equal(advisorPhone('(605) 385 1234'), '(605) 385 1234');
  for (const value of ['', 'llámame', '12345', '1'.repeat(16), '300 123 4567 ext', null, 3001234567]) assert.equal(advisorPhone(value), '');
  assert.deepEqual(advisorOf({ full_name: 'Lina Martínez', phone: '3001234567' }), { name: 'Lina Martínez', phone: '300 123 4567' });
  assert.deepEqual(advisorOf({ full_name: 'Lina', phone: 'x' }), { name: 'Lina' });
  for (const value of [undefined, null, {}, { phone: '3001234567' }, { full_name: '   ' }]) assert.equal(advisorOf(value), undefined);
});

test('quotations take the adviser from the authenticated user and never from the request', async () => {
  const seen = [];
  const quotations = {
    preview: async (...input) => { seen.push(input.at(-1)); return {}; }, issue: async (...input) => { seen.push(input.at(-1)); return {}; },
    get: async () => ({}), list: async () => [], summary: async id => ({ id }),
  };
  const call = (path, metadata, body) => handleApi(new Request(`http://localhost/api/v1/${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers }),
    path.split('/'), config, { quotations, fetcher: async url => Response.json(String(url).endsWith('/current_user_role') ? 'asesor' : { id: owner, user_metadata: metadata }) });
  const body = { project_id: project, advisor: { name: 'Otra persona' } };
  await call('quotations/preview', { full_name: 'Lina Martínez', phone: '3001234567' }, body);
  await call('quotations/issue', { full_name: 'Lina Martínez' }, body);
  await call('quotations/preview', {}, body);
  assert.deepEqual(seen, [{ name: 'Lina Martínez', phone: '300 123 4567' }, { name: 'Lina Martínez' }, undefined]);
  assert.deepEqual(await (await call('quotations/summary', {})).json(), { id: owner });
});

test('the official PDF names the adviser only when the issued copy has one', async t => {
  const text = [];
  t.mock.method(PDFPage.prototype, 'drawText', value => { text.push(value); });
  const line = { product_id: project, sku: 'Q-1', name: 'Piso', target: 'piso', quantity: '1', unit: 'm2', unit_amount_minor: '100000', minor_unit_scale: 0, currency: 'COP' };
  const snapshot = computeQuotation({ project: { id: project, name: 'Casa', client: 'Ana', city: 'Cali', execution_date: '2027-06-01' },
    lines: [line], validity: { from: '2027-01-01' }, discount: null, iva: null });
  await renderQuotationPdf(snapshot, 'COT-1', '2027-01-01T12:00:00Z');
  assert.equal(text.includes('Tu asesor'), false);
  await renderQuotationPdf({ ...snapshot, advisor: { name: 'Lina Martínez', phone: '300 123 4567' } }, 'COT-1', '2027-01-01T12:00:00Z');
  assert.deepEqual(text.slice(text.indexOf('Tu asesor') + 1).slice(0, 2), ['Lina Martínez', '300 123 4567']);
});

test('the work summary counts only the own records and starts the month at midnight in Colombia', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-02-01T03:00:00Z') });
  const urls = [], latest = { id: project, folio: 'COT-2027-00012', issued_at: '2027-01-30T15:00:00Z', client: 'Ana', project_name: 'Casa' };
  let empty = false;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(String(input));
    urls.push(url);
    assert.equal(url.searchParams.get('owner_id'), `eq.${owner}`);
    if (options.headers.Prefer !== 'count=exact') return Response.json(empty ? [] : [latest]);
    const total = empty ? 0 : url.pathname.endsWith('/projects') ? 9 : url.searchParams.has('created_at') ? 3 : 12;
    return Response.json([], { status: total ? 206 : 200, headers: { 'Content-Range': total ? `0-0/${total}` : '*/0' } });
  });
  const service = quotationService(config.url, 'sb_secret_test');
  assert.deepEqual(await service.summary(owner), { projects: 9, issued: 12, issued_this_month: 3, latest });
  // En UTC ya es febrero; en Colombia todavía es 31 de enero.
  assert.equal(urls.find(u => u.searchParams.has('created_at')).searchParams.get('created_at'), 'gte.2027-01-01T00:00:00-05:00');
  empty = true;
  assert.deepEqual(await service.summary(owner), { projects: 0, issued: 0, issued_this_month: 0, latest: null });
  await assert.rejects(service.summary('nope'), /INVALID_QUOTATION/);
});
