-- Remove workspace membership before requesting the irreversible Auth soft delete.
-- A retained UUID keeps ownership, audit references and issued documents intact.
create index user_management_removal_idx on public.user_management_audit(target_id, id desc)
  where action = 'access_removed';

create or replace function public.admin_list_users(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  -- Only a confirmed, active administrator may manage other accounts.
  if not public.is_admin(p_actor) or not exists (
    select 1 from auth.users where id = p_actor and email_confirmed_at is not null
      and deleted_at is null and (banned_until is null or banned_until <= now())
  ) then return jsonb_build_object('status', 'forbidden'); end if;

  return jsonb_build_object('status', 'ok', 'users', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'role', coalesce(r.role, removal.previous_value),
      'pending', r.user_id is not null and u.invited_at is not null and u.email_confirmed_at is null,
      'removing', r.user_id is null
    ) order by u.email, u.id)
    from auth.users u
    left join public.user_roles r on r.user_id = u.id
    left join lateral (
      select previous_value from public.user_management_audit
      where target_id = u.id and action = 'access_removed' order by id desc limit 1
    ) removal on r.user_id is null
    where u.deleted_at is null and (r.user_id is not null or removal.previous_value is not null)
  ), '[]'::jsonb));
end $$;
revoke all on function public.admin_list_users(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_users(uuid) to service_role;

-- Same lock as role changes. The actor must remain a different active admin,
-- so concurrent removals/demotions cannot remove the last administrator.
grant delete on public.user_roles to service_role;
create function public.admin_remove_user(
  p_actor uuid, p_target uuid, p_email text, p_role text, p_pending boolean
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  directory jsonb;
  target jsonb;
  old_role text;
begin
  perform pg_advisory_xact_lock(1907621);
  directory := public.admin_list_users(p_actor);
  if directory->>'status' is distinct from 'ok' then return 'forbidden'; end if;
  if p_actor = p_target then return 'self'; end if;
  select value into target from jsonb_array_elements(directory->'users') as members(value)
    where value->>'id' = p_target::text;
  if target is null then return 'not_found'; end if;

  -- Only a previously audited removal can resume after an Auth outage.
  if (target->>'removing')::boolean then return 'ready'; end if;
  if target->>'email' is distinct from p_email or target->>'role' is distinct from p_role
    or (target->>'pending')::boolean is distinct from p_pending then return 'changed'; end if;

  delete from public.user_roles where user_id = p_target and role = p_role returning role into old_role;
  if not found then return 'changed'; end if;
  insert into public.user_management_audit(actor_id,target_id,action,previous_value,new_value)
    values (p_actor,p_target,'access_removed',old_role,case when p_pending then 'invite_revoked' else 'member_removed' end);
  return 'ready';
end $$;
revoke all on function public.admin_remove_user(uuid,uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_remove_user(uuid,uuid,text,text,boolean) to service_role;

-- A previously issued JWT may still identify a user even after their role is gone.
-- Preserve existing ownership and publication policies and require membership too.
do $$
declare
  relation_name text;
begin
  foreach relation_name in array array['projects','project_visits','render_jobs','catalog_products','price_versions'] loop
    execute format('create policy active_members_only on public.%I as restrictive for all to authenticated
      using ((select public.current_user_role()) is not null)
      with check ((select public.current_user_role()) is not null)', relation_name);
  end loop;
end $$;

-- The two existing SECURITY DEFINER writers bypass RLS. Extend their initial
-- guard, preserving the versioned signatures, grants and revision checks.
do $$
declare
  writer regprocedure;
  definition text;
begin
  foreach writer in array array[
    'public.save_project_draft(uuid,bigint,text,text,text,date,date)'::regprocedure,
    'public.save_project_visit_draft(uuid,bigint,text,text,text,text,text,text,text,text,text)'::regprocedure
  ] loop
    definition := pg_get_functiondef(writer);
    if strpos(definition, 'if v_actor is null then') = 0 then
      raise exception 'Unexpected authorization guard on %', writer;
    end if;
    execute replace(definition, 'if v_actor is null then',
      'if v_actor is null or public.current_user_role() is null then');
  end loop;
end $$;
