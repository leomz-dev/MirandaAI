-- El editor del catálogo fija los precios que usa la cotización.
-- Antes solo guardaba un borrador privado y la tarifa vigente se cargaba aparte.
-- Nada se borra: la tarifa que deja de valer queda como `retired`, con su autor y su fecha de alta.
alter table public.catalog_reference_prices
  add column created_by uuid references auth.users(id) on delete set null;
grant insert, update (status) on public.catalog_reference_prices to service_role;

-- Tarifas vigentes de una referencia y su versión, para no pisar el cambio de otro administrador.
create function public.get_catalog_reference_prices(p_actor_id uuid, p_batch_id uuid, p_source_row integer)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  if not exists (select 1 from public.catalog_import_staging s
    where s.batch_id = p_batch_id and s.source_row = p_source_row) then
    return pg_catalog.jsonb_build_object('status','not_found');
  end if;
  return (select pg_catalog.jsonb_build_object('status','ok',
      'version', pg_catalog.md5(coalesce(pg_catalog.string_agg(p.id::text, ',' order by p.id), '')),
      'prices', coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'city', p.city, 'unit', p.unit, 'amount_cop', p.amount_minor::text,
        'valid_from', p.valid_from, 'valid_until', p.valid_until, 'test', p.is_test
      ) order by p.city, p.valid_from), '[]'::jsonb))
    from public.catalog_reference_prices p
    where p.batch_id = p_batch_id and p.source_row = p_source_row and p.status = 'published');
end $$;

-- Reemplaza las tarifas de una referencia por las que confirmó un administrador.
-- La clave del servidor no basta como autorización: aquí se comprueba quién lo pide.
create function public.publish_catalog_reference_prices(
  p_actor_id uuid, p_batch_id uuid, p_source_row integer, p_expected_version text, p_prices jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_current jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_batch_id::text || ':' || p_source_row::text, 0));
  v_current := public.get_catalog_reference_prices(p_actor_id, p_batch_id, p_source_row);
  if v_current->>'status' <> 'ok' then return v_current; end if;
  if v_current->>'version' is distinct from p_expected_version then
    return pg_catalog.jsonb_build_object('status','version_conflict');
  end if;
  if p_prices is null or pg_catalog.jsonb_typeof(p_prices) <> 'array'
     or pg_catalog.jsonb_array_length(p_prices) > 30
     or exists (
       select 1 from pg_catalog.jsonb_to_recordset(p_prices)
         as x(city text, unit text, amount_cop text, valid_from text, valid_until text)
       where nullif(pg_catalog.btrim(x.city),'') is null
         or coalesce(x.unit,'') not in ('unit','m2','ml')
         or coalesce(x.amount_cop,'') !~ '^[1-9][0-9]{0,11}$'
         or coalesce(x.valid_from,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         or coalesce(x.valid_until,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
     -- La unidad es de la referencia: si cambiara por ciudad, la cantidad elegida no serviría.
     or (select count(distinct x.unit) > 1 from pg_catalog.jsonb_to_recordset(p_prices) as x(unit text)) then
    return pg_catalog.jsonb_build_object('status','invalid_price');
  end if;

  -- Las que no cambian se quedan como están, con su fecha y su autor.
  update public.catalog_reference_prices p set status = 'retired'
  where p.batch_id = p_batch_id and p.source_row = p_source_row and p.status = 'published'
    and not exists (
      select 1 from pg_catalog.jsonb_to_recordset(p_prices)
        as x(city text, unit text, amount_cop bigint, valid_from date, valid_until date, test boolean)
      where pg_catalog.btrim(x.city) = p.city and x.unit = p.unit and x.amount_cop = p.amount_minor
        and x.valid_from = p.valid_from and x.valid_until = p.valid_until and coalesce(x.test,false) = p.is_test);
  insert into public.catalog_reference_prices
    (batch_id, source_row, city, unit, amount_minor, valid_from, valid_until, status, is_test, created_by)
  select p_batch_id, p_source_row, pg_catalog.btrim(x.city), x.unit, x.amount_cop, x.valid_from, x.valid_until,
    'published', coalesce(x.test,false), p_actor_id
  from pg_catalog.jsonb_to_recordset(p_prices)
    as x(city text, unit text, amount_cop bigint, valid_from date, valid_until date, test boolean)
  where not exists (
    select 1 from public.catalog_reference_prices p
    where p.batch_id = p_batch_id and p.source_row = p_source_row and p.status = 'published'
      and p.city = pg_catalog.btrim(x.city) and p.unit = x.unit and p.amount_minor = x.amount_cop
      and p.valid_from = x.valid_from and p.valid_until = x.valid_until and p.is_test = coalesce(x.test,false));
  return public.get_catalog_reference_prices(p_actor_id, p_batch_id, p_source_row);
exception
  when exclusion_violation then return pg_catalog.jsonb_build_object('status','price_overlap');
  when check_violation or datetime_field_overflow or invalid_datetime_format then
    return pg_catalog.jsonb_build_object('status','invalid_price');
end $$;

revoke all on function public.get_catalog_reference_prices(uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.publish_catalog_reference_prices(uuid,uuid,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.get_catalog_reference_prices(uuid,uuid,integer) to service_role;
grant execute on function public.publish_catalog_reference_prices(uuid,uuid,integer,text,jsonb) to service_role;
