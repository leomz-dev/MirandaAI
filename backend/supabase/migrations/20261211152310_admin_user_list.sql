create function public.admin_list_users(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_actor) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  return jsonb_build_object('status', 'ok', 'users',
    coalesce((select jsonb_agg(jsonb_build_object('id', r.user_id, 'email', u.email, 'role', r.role) order by u.email, r.user_id)
      from public.user_roles r join auth.users u on u.id = r.user_id), '[]'::jsonb));
end $$;
revoke all on function public.admin_list_users(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_users(uuid) to service_role;
