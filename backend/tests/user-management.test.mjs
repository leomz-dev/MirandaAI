import test from 'node:test';
import assert from 'node:assert/strict';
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
