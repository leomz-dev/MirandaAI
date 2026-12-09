import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.ts';

const config = { url: 'http://localhost:54321', key: 'sb_publishable_test' };
const user = crypto.randomUUID();
const project = crypto.randomUUID();
function fixture() {
  let role = 'asesor';
  const calls = [];
  const workspace = Object.fromEntries(['projects', 'project', 'quotations', 'quotation'].map(method =>
    [method, async (...args) => { calls.push([method,...args]); return {}; }]));
  const deps = { workspace, quotations: {}, fetcher: async input => Response.json(
    input.endsWith('/auth/v1/user') ? { id: user, user_metadata: {role: 'administrador'} } : role
  ) };
  function get(path, method='GET') {
    const url = new URL('http://localhost/admin/workspace/'+path);
    url.searchParams.set('owner_id', crypto.randomUUID());
    return handleApi(new Request(url, {method, headers:{Authorization:'Bearer fixture'}}),
      url.pathname.slice(1).split('/'), config, deps);
  }
  return { get, calls, assign: next => { role=next; } };
}
test('current role is mandatory on every team read, including bookmarked documents',async()=>{
  const {get,calls,assign} = fixture();
  for (const path of ['projects','quotations','projects/'+project,'quotations/'+project])
    assert.equal((await get(path)).status,403);
  assert.equal(calls.length,0);
  assign('administrador');
  assert.equal((await get('projects?offset=50')).status,200);
  assert.equal((await get('quotations/'+project)).status,200);
  assert.deepEqual(calls,[['projects',user,50],['quotation',user,project]]);
  assign('asesor');
  assert.equal((await get('quotations/'+project)).status,403);
  assert.equal(calls.length,2);
});
test('the team API has no write methods and validates IDs and page offsets',async()=>{
  const {get,calls,assign}=fixture();
  assign('administrador');
  for(const method of ['POST','PUT','DELETE','PATCH'])
    assert.equal((await get('projects/'+project,method)).status,405);
  for(const path of ['quotations/issue','projects?offset=-1','projects/not-an-id'])
    assert.equal((await get(path)).status,400);
  assert.equal(calls.length,0);
});
