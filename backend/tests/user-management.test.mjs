import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.ts';
import { adminService } from '../src/admin.ts';

const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const target = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('role change sends the authenticated actor to the authorization function', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.match(url, /admin_change_user_role$/);
      assert.deepEqual(JSON.parse(options.body), {p_actor: actor, p_target: target, p_role: 'asesor'});
      return Response.json('updated');
    };
    const service = adminService('https://example.supabase.co', 'sb_secret_test', 'https://example.supabase.co');
    assert.deepEqual(await service.changeUserRole(actor, target, 'asesor'), {status:'updated'});
  } finally { globalThis.fetch = original; }
});

test('last administrator error is returned as a conflict', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json('last_administrator');
    const service = adminService('https://example.supabase.co', 'sb_secret_test', 'https://example.supabase.co');
    await assert.rejects(service.changeUserRole(actor, target, 'asesor'), error => error.status === 409 && error.code === 'LAST_ADMINISTRATOR');
  } finally { globalThis.fetch = original; }
});

const invite = {email: 'test@example.test', role: 'administrador', delivery: 'link'};
const service = adminService('https://example.supabase.co', 'sb_secret_test', 'https://example.supabase.co');

test('only admins can create accounts and duplicate addresses never reach Auth', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({status:'forbidden'}));
  await assert.rejects(service.inviteUser(actor, invite), {code:'ADMIN_REQUIRED'});
  request.mock.mockImplementation(async () => Response.json({status:'ok', users:[{id:target, email:invite.email, pending:false}]}));
  await assert.rejects(service.inviteUser(actor, invite), {code:'EMAIL_EXISTS'});
  await assert.rejects(service.inviteUser(actor, {...invite, resend:target}), {code:'INVITE_CHANGED'});
  await assert.rejects(service.inviteUser(actor, {...invite, role:'owner'}), {code:'INVALID_INVITATION'});
  assert.equal(request.mock.callCount(), 3);
  for (const call of request.mock.calls) assert.match(call.arguments[0], /admin_list_users$/);
});

test('invite and resend authorize first, audit the target and never return Auth internals', async t => {
  for (const delivery of ['link','email']) {
    const resend = delivery === 'email';
    const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
      const body = JSON.parse(options.body);
      if (url.endsWith('admin_list_users')) {
        assert.equal(body.p_actor,actor);
        return Response.json({status:'ok', users:resend ? [{id:target,email:invite.email,pending:true}] : []});
      }
      if (url.endsWith('admin_record_invite')) {
        assert.deepEqual(body,{p_actor:actor,p_target:target,p_role:invite.role,p_email:invite.email,p_resend:resend});
        return Response.json('administrador');
      }
      assert.equal(new URL(url).pathname,resend ? '/auth/v1/invite' : '/auth/v1/admin/generate_link');
      assert.equal(body.email,invite.email);
      return Response.json({id:target,email:invite.email,hashed_token:'example-token',internal:'private'});
    });
    const result = await service.inviteUser(actor, {...invite,delivery,resend:resend ? target : undefined});
    assert.deepEqual(result,resend ? {role:invite.role} : {role:invite.role,token:'example-token'});
    assert.equal(request.mock.callCount(),3);
    request.mock.restore();
  }
});

test('only a current administrator can remove a different account using the session actor', async t => {
  const call = t.mock.fn(async () => ({status:'removed'}));
  const member = {user_id:target, email:'user@example.test', role:'asesor', pending:false};
  const config = {url:'http://127.0.0.1:54321',key:'sb_publishable_test'};
  async function send(role, payload, route='admin/users/remove') {
    return handleApi(new Request('http://local/'+route,{
      method:'POST', headers:{Authorization:'Bearer local','Content-Type':'application/json'},
      body: JSON.stringify(payload),
    }),route.split('/'),config,{
      admin:{removeUser:call},
      fetcher:async url=>Response.json(url.endsWith('/user')?{id:actor,user_metadata:{role:'administrador'}}:role),
    });
  }
  assert.equal((await send('asesor',member)).status,403);
  assert.equal((await send(null,member,'quotations/preview')).status,403);
  assert.equal((await send('administrador',{...member,user_id:actor.toUpperCase()})).status,409);
  assert.equal((await send('administrador',{user_id:target})).status,400);
  assert.equal(call.mock.callCount(),0);
  const response=await send('administrador',{...member, actor_id:target});
  assert.equal(response.status,200);
  assert.deepEqual(call.mock.calls[0].arguments,[actor,target,member.email,'asesor',false]);
});

test('removal requires a committed revocation, uses only Auth soft deletion and never returns credentials',async t=>{
  const email='user@example.test';
  const request=t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.endsWith('/rpc/admin_remove_user')){
      assert.deepEqual(JSON.parse(init.body),{p_actor:actor,p_target:target,p_email:email,p_role:'asesor',p_pending:true});
      return Response.json('ready');
    }
    assert.equal(url,'https://example.supabase.co/auth/v1/admin/users/'+target);
    assert.equal(init.method,'DELETE');
    assert.deepEqual(JSON.parse(init.body),{should_soft_delete:true});
    assert.equal(init.redirect,'error');
    return Response.json({email, private:'never returned'});
  });
  assert.deepEqual(await service.removeUser(actor,target,email,'asesor',true),{status:'removed'});
  assert.equal(request.mock.callCount(),2);
});

test('stale, missing and unauthorized targets never reach Auth, even on a retry', async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>Response.json('forbidden'));
  const remove=()=>service.removeUser(actor,target,null,'asesor',false);
  await assert.rejects(service.removeUser(actor,actor,null,'asesor',false),{code:'SELF_REMOVAL'});
  await assert.rejects(remove(),{code:'ADMIN_REQUIRED'});
  for(const [status,code] of [['changed','MEMBER_CHANGED'],['not_found','USER_NOT_FOUND'],['unknown','ADMIN_BACKEND_UNAVAILABLE']]){
    request.mock.mockImplementation(async()=>Response.json(status));
    await assert.rejects(remove(),{code});
  }
  assert.equal(request.mock.callCount(),4);
  for(const call of request.mock.calls)assert.match(call.arguments[0],/admin_remove_user$/);
  request.mock.mockImplementation(async url=>url.endsWith('admin_remove_user') ?
    Response.json('ready') : new Response(null,{status:503}));
  await assert.rejects(remove(),{code:'REMOVAL_PENDING'});
  request.mock.mockImplementation(async()=>Response.json({status:'ok',users:[
    {id:target,email:invite.email,pending:true,removing:true},
  ]}));
  await assert.rejects(service.inviteUser(actor,{...invite,resend:target}),{code:'REMOVAL_PENDING'});
});
