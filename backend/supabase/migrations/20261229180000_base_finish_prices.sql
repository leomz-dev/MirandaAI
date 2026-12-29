-- Los acabados base tienen dónde ponerles precio: estucado y cielo raso por m² (Remodelación) y
-- trabajos cerrados por metraje (Obra gris). La cotización ya leía estas dos tablas, pero solo se
-- podían cambiar desde la base de datos.
-- Nada se borra: el precio que deja de valer queda como `retired`, con su autor y su fecha de alta.
alter table public.finish_prices
  add column created_by uuid references auth.users(id) on delete set null;
alter table public.obra_gris_area_prices
  add column created_by uuid references auth.users(id) on delete set null;
grant insert, update (status) on public.finish_prices, public.obra_gris_area_prices to service_role;

-- Precios vigentes de una ciudad y su versión, para no pisar el cambio de otro administrador.
-- Sin metraje son los de por m²; con metraje, los de ese tamaño de apartamento.
create function public.get_base_finish_prices(p_actor_id uuid, p_city text, p_area_m2 numeric)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  if p_area_m2 is not null and not exists (select 1 from public.builder_project_units u where u.area_m2 = p_area_m2) then
    return pg_catalog.jsonb_build_object('status','not_found');
  end if;
  return (
    with rates as (
      select f.id, f.item, f.finish, f.amount_minor, f.valid_from, f.valid_until, f.is_test
        from public.finish_prices f
        where p_area_m2 is null and f.city = p_city and f.status = 'published'
      union all
      select a.id, a.item, a.finish, a.amount_minor, a.valid_from, a.valid_until, a.is_test
        from public.obra_gris_area_prices a
        where a.area_m2 = p_area_m2 and a.city = p_city and a.status = 'published')
    select pg_catalog.jsonb_build_object('status','ok',
      'version', pg_catalog.md5(coalesce(pg_catalog.string_agg(r.id::text, ',' order by r.id), '')),
      'prices', coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'item', r.item, 'finish', r.finish, 'amount_cop', r.amount_minor::text,
        'valid_from', r.valid_from, 'valid_until', r.valid_until, 'test', r.is_test
      ) order by r.item, r.finish, r.valid_from), '[]'::jsonb))
    from rates r);
end $$;

-- Reemplaza esos precios por los que confirmó un administrador.
-- La clave del servidor no basta como autorización: aquí se comprueba quién lo pide.
create function public.publish_base_finish_prices(
  p_actor_id uuid, p_city text, p_area_m2 numeric, p_expected_version text, p_prices jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_current jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'base_finish:' || coalesce(p_city,'') || ':' || coalesce(pg_catalog.trim_scale(p_area_m2)::text,'m2'), 0));
  v_current := public.get_base_finish_prices(p_actor_id, p_city, p_area_m2);
  if v_current->>'status' <> 'ok' then return v_current; end if;
  if v_current->>'version' is distinct from p_expected_version then
    return pg_catalog.jsonb_build_object('status','version_conflict');
  end if;
  if p_prices is null or pg_catalog.jsonb_typeof(p_prices) <> 'array'
     or pg_catalog.jsonb_array_length(p_prices) > 200
     or exists (
       select 1 from pg_catalog.jsonb_to_recordset(p_prices)
         as x(item text, finish text, amount_cop text, valid_from text, valid_until text)
       where x.item is null or x.finish is null
         or coalesce(x.amount_cop,'') !~ '^[1-9][0-9]{0,11}$'
         or coalesce(x.valid_from,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         or coalesce(x.valid_until,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
    return pg_catalog.jsonb_build_object('status','invalid_price');
  end if;

  -- Los que no cambian se quedan como están, con su fecha y su autor.
  if p_area_m2 is null then
    update public.finish_prices p set status = 'retired'
    where p.city = p_city and p.status = 'published' and not exists (
      select 1 from pg_catalog.jsonb_to_recordset(p_prices)
        as x(item text, finish text, amount_cop bigint, valid_from date, valid_until date, test boolean)
      where x.item = p.item and x.finish = p.finish and x.amount_cop = p.amount_minor
        and x.valid_from = p.valid_from and x.valid_until = p.valid_until and coalesce(x.test,false) = p.is_test);
    insert into public.finish_prices (item, finish, city, amount_minor, valid_from, valid_until, status, is_test, created_by)
    select x.item, x.finish, p_city, x.amount_cop, x.valid_from, x.valid_until, 'published', coalesce(x.test,false), p_actor_id
    from pg_catalog.jsonb_to_recordset(p_prices)
      as x(item text, finish text, amount_cop bigint, valid_from date, valid_until date, test boolean)
    where not exists (
      select 1 from public.finish_prices p
      where p.city = p_city and p.status = 'published' and p.item = x.item and p.finish = x.finish and p.amount_minor = x.amount_cop
        and p.valid_from = x.valid_from and p.valid_until = x.valid_until and p.is_test = coalesce(x.test,false));
  else
    update public.obra_gris_area_prices p set status = 'retired'
    where p.area_m2 = p_area_m2 and p.city = p_city and p.status = 'published' and not exists (
      select 1 from pg_catalog.jsonb_to_recordset(p_prices)
        as x(item text, finish text, amount_cop bigint, valid_from date, valid_until date, test boolean)
      where x.item = p.item and x.finish = p.finish and x.amount_cop = p.amount_minor
        and x.valid_from = p.valid_from and x.valid_until = p.valid_until and coalesce(x.test,false) = p.is_test);
    insert into public.obra_gris_area_prices (area_m2, item, finish, city, amount_minor, valid_from, valid_until, status, is_test, created_by)
    select p_area_m2, x.item, x.finish, p_city, x.amount_cop, x.valid_from, x.valid_until, 'published', coalesce(x.test,false), p_actor_id
    from pg_catalog.jsonb_to_recordset(p_prices)
      as x(item text, finish text, amount_cop bigint, valid_from date, valid_until date, test boolean)
    where not exists (
      select 1 from public.obra_gris_area_prices p
      where p.area_m2 = p_area_m2 and p.city = p_city and p.status = 'published' and p.item = x.item and p.finish = x.finish
        and p.amount_minor = x.amount_cop and p.valid_from = x.valid_from and p.valid_until = x.valid_until
        and p.is_test = coalesce(x.test,false));
  end if;
  return public.get_base_finish_prices(p_actor_id, p_city, p_area_m2);
exception
  when exclusion_violation then return pg_catalog.jsonb_build_object('status','price_overlap');
  when check_violation or datetime_field_overflow or invalid_datetime_format then
    return pg_catalog.jsonb_build_object('status','invalid_price');
end $$;

revoke all on function public.get_base_finish_prices(uuid,text,numeric) from public, anon, authenticated;
revoke all on function public.publish_base_finish_prices(uuid,text,numeric,text,jsonb) from public, anon, authenticated;
grant execute on function public.get_base_finish_prices(uuid,text,numeric) to service_role;
grant execute on function public.publish_base_finish_prices(uuid,text,numeric,text,jsonb) to service_role;
