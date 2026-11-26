-- Governance hardening for functions that Supabase creates outside our migrations.
-- public.rls_auto_enable() is the dashboard's RLS helper; end users must never execute it.
-- Guarded so the migration stays valid where the function does not exist yet.
do $$ begin
  if exists(
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable'
  ) then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;
