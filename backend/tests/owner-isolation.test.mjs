import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.ts';
import { privateDraftService } from '../src/private-drafts.ts';
import { quotationService } from '../src/quotations.ts';
import { roomService } from '../src/room-configuration.ts';

const config = { url: 'http://127.0.0.1:54321', key: 'sb_publishable_local_test' };
const secret = 'sb_secret_local_test';
const id = () => crypto.randomUUID();
const advisor = () => ({ owner: id(), project: id(), room: id(), quote: id(), photo: id() });
const photoKey = a => `${a.owner}/${a.room}/${a.photo}.jpg`;

function workspace(t) {
  const a = advisor(), b = advisor();
  const accounts = [a, b];
  const tables = {
    projects: accounts.map(user => ({
      id: user.project, owner_id: user.owner, city: 'Barranquilla', execution_date: '2027-01-01',
    })),
    project_visits: accounts.map(user => ({
      id: user.room, owner_id: user.owner, project_id: user.project, revision: 1,
    })),
    room_configuration_drafts: accounts.map(user => ({
      room_id: user.room, owner_id: user.owner,
      snapshot: { photo_key: photoKey(user), selection: [{ name: user.room }] },
    })),
    quotations: accounts.map(user => ({
      id: user.quote, owner_id: user.owner, project_id: user.project, folio: `COT-${user.quote}`,
      created_at: '2026-12-12T15:00:00Z', snapshot: { project: { id: user.project }, totals: { total_minor: '45000' } },
    })),
    quotation_documents: accounts.map(user => ({
      quotation_id: user.quote, owner_id: user.owner, status: 'archived', storage_key: `${user.owner}/${user.quote}.pdf`,
    })),
  };
  const privileged = [], signed = [];
  // Return rows based on the actual filters, without implicit RLS. This also
  // exercises the ownership check if a visit from another account is returned.
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const { pathname, searchParams } = new URL(input);
    const headers = new Headers(options.headers);
    if (headers.get('apikey') === secret) privileged.push(pathname);
    if (pathname === '/auth/v1/user') {
      const user = accounts.find(account => headers.get('authorization') === `Bearer ${account.owner}`);
      return Response.json({ id: user.owner });
    }
    if (pathname === '/rest/v1/rpc/current_user_role') return Response.json('asesor');
    if (pathname.startsWith('/storage/v1/object/sign/')) {
      signed.push(pathname);
      return Response.json({ signedURL: '/object/sign/fixture' });
    }
    const rows = tables[pathname.slice('/rest/v1/'.length)];
    if (!rows || (options.method ?? 'GET') !== 'GET') throw new Error(`Unexpected request: ${pathname}`);
    return Response.json(rows.filter(row => [...searchParams].every(([column, value]) =>
      !value.startsWith('eq.') || row[column] === value.slice(3)
    )));
  });

  const deps = {
    rooms: roomService(config.url, secret),
    quotations: quotationService(config.url, secret),
    privateDrafts: privateDraftService(config.url, secret),
  };
  async function request(user, path, body) {
    const req = new Request(`http://localhost/api/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${user.owner}`, 'Content-Type': 'application/json', 'Idempotency-Key': id() },
      body: JSON.stringify(body),
    });
    const res = await handleApi(req, path.split('?')[0].split('/'), config, deps);
    return { status: res.status, data: await res.json() };
  }
  return { a, b, request, privileged, signed, tables };
}

test('each advisor lists only their own quotes, even if the URL supplies another owner', async t => {
  const { a, b, request } = workspace(t);
  for (const [user, other] of [[a, b], [b, a]]) {
    const own = await request(user, `quotations?project_id=${user.project}&owner_id=${other.owner}`);
    assert.equal(own.status, 200);
    assert.deepEqual(own.data.map(row => row.id), [user.quote]);
    const foreign = await request(user, `quotations?project_id=${other.project}&owner_id=${other.owner}`);
    assert.deepEqual(foreign, { status: 200, data: [] });
  }
});

test('a quote ID grants neither its snapshot nor a PDF URL to another advisor', async t => {
  const { a, b, request, signed, privileged } = workspace(t);
  const denied = await request(a, `quotations/${b.quote}?owner_id=${b.owner}`);
  assert.equal(denied.status, 404);
  assert.equal(denied.data.error.code, 'NOT_FOUND');
  assert.deepEqual(privileged, ['/rest/v1/quotations']);
  assert.deepEqual(signed, []);
  const own = await request(b, `quotations/${b.quote}`);
  assert.equal(own.status, 200);
  assert.equal(own.data.project.id, b.project);
  assert.deepEqual(signed, [`/storage/v1/object/sign/quotation-pdfs/${b.owner}/${b.quote}.pdf`]);
});

test('preview and issue stop at the project owner check before loading selections or issuing a folio', async t => {
  const { a, b, request, privileged } = workspace(t);
  for (const action of ['preview', 'issue']) {
    const denied = await request(a, `quotations/${action}`, {
      project_id: b.project, owner_id: b.owner, discount: null, iva: null,
    });
    assert.equal(denied.status, 404);
    assert.equal(denied.data.error.code, 'NOT_FOUND');
  }
  assert.deepEqual(privileged, ['/rest/v1/projects', '/rest/v1/projects']);
});

test('a foreign visit cannot be used to read or change a room, request an upload or access an image plan', async t => {
  const { a, b, request, privileged } = workspace(t);
  for (const [path, body] of [
    [`rooms/${b.room}/configuration`],
    [`rooms/${b.room}/configuration`, { expected_revision: 0, source_revision: 1, expected_project_revision: 1, photo_key: null, selection: [] }],
    [`rooms/${b.room}/photo-upload`, { mime_type: 'image/jpeg', size_bytes: 1024 }],
    [`drafts/image_plan/${b.room}`],
    [`drafts/image_plan/${b.room}`, { expected_revision: 0, payload: { instructions: '', references: [] } }],
  ]) {
    const denied = await request(a, path, body);
    assert.equal(denied.status, 404, path);
    assert.equal(denied.data.error.code, 'NOT_FOUND');
  }
  assert.deepEqual(privileged, []);
});

test('a room returns its own materials and only signs a photo belonging to that owner and visit', async t => {
  const { a, b, request, tables, signed } = workspace(t);
  const room = tables.room_configuration_drafts[0];
  const path = `rooms/${a.room}/configuration`;
  tables.room_configuration_drafts.unshift({ ...tables.room_configuration_drafts[1], room_id: a.room });
  for (const invalid of [`${b.owner}/${a.room}/${a.photo}.jpg`, `${a.owner}/${b.room}/${a.photo}.jpg`]) {
    room.snapshot.photo_key = invalid;
    const result = await request(a, path);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data.record.snapshot.selection, [{ name: a.room }]);
    assert.equal(result.data.photo_url, null);
    assert.deepEqual(signed, []);
  }
  room.snapshot.photo_key = photoKey(a);
  const own = await request(a, path);
  assert.equal(own.status, 200);
  assert.equal(own.data.photo_url, `${config.url}/storage/v1/object/sign/fixture`);
  assert.deepEqual(signed, [`/storage/v1/object/sign/room-draft-photos/${photoKey(a)}`]);
});

test('an advisor cannot attach a different owner’s photo to their own room', async t => {
  const { a, b, request, privileged } = workspace(t);
  const denied = await request(a, `rooms/${a.room}/configuration`, {
    expected_revision: 0, source_revision: 1, expected_project_revision: 1,
    photo_key: photoKey(b), selection: [],
  });
  assert.equal(denied.status, 400);
  assert.equal(denied.data.error.code, 'INVALID_ROOM_PHOTO');
  assert.deepEqual(privileged, []);
});
