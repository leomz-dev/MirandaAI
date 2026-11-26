-- Role governance only: no catalog publication, prices, jobs or render access.
create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'asesor' check (role in ('administrador','asesor')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.user_roles enable row level security;
revoke all on public.user_roles from public, anon, authenticated;
grant select, insert, update on public.user_roles to service_role;
create index user_roles_role_idx on public.user_roles(role);

-- Server-side helper for administrative policies. Never granted to end users.
create function public.is_admin(p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.user_roles where user_id=p_user and role='administrador')
$$;
revoke all on function public.is_admin(uuid) from public, anon, authenticated;
grant execute on function public.is_admin(uuid) to service_role;

-- Self-read only: an authenticated account may learn its own role, never another's.
create function public.current_user_role() returns text language sql stable security definer set search_path='' as $$
  select role from public.user_roles where user_id = auth.uid()
$$;
revoke all on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated, service_role;

-- New Auth accounts start as advisors; promotion is always explicit.
create function public.assign_default_user_role() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.user_roles(user_id, role) values (new.id, 'asesor') on conflict (user_id) do nothing;
  return new;
end $$;
revoke all on function public.assign_default_user_role() from public, anon, authenticated;
create trigger on_auth_user_created_assign_role after insert on auth.users for each row execute function public.assign_default_user_role();

-- Backfill existing accounts before any promotion.
insert into public.user_roles(user_id, role) select id, 'asesor' from auth.users on conflict (user_id) do nothing;

-- The database owner must assign the first administrator for this environment.
