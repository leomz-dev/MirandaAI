begin;
insert into public.catalog_import_staging(batch_id,sheet,source_row,source_file,source_sha256,product_data)
  select '86000000-0000-4000-8000-000000000001','02_PRODUCTOS',5,'catalogo.xlsx',repeat('a',64), jsonb_object_agg(k,'')
  from unnest(array['ID_Producto','Nombre_Comercial','Espacio_Principal','Categoria','Material','Acabado_Color','Medidas_cm','Unidad_Venta',
    'Tipo_Elemento_IA','Accion_IA','Descripcion_Visual_IA','Archivo_Foto','Archivo_Textura']) k;
insert into public.user_roles(user_id,role) values('00000000-0000-4000-8000-000000000001','administrador')
  on conflict (user_id) do update set role = excluded.role;
insert into public.catalog_reference_prices(batch_id,source_row,city,unit,amount_minor,valid_from,valid_until,status,is_test) values
  ('86000000-0000-4000-8000-000000000001',5,'Bogotá','m2',78400,'2027-01-01','2028-01-01','published',true),
  ('86000000-0000-4000-8000-000000000001',5,'Cali','m2',74400,'2027-01-01','2028-01-01','published',true);
set local role service_role;
do $$
declare
  admin constant uuid := '00000000-0000-4000-8000-000000000001';
  advisor constant uuid := '00000000-0000-4000-8000-000000000002';
  batch constant uuid := '86000000-0000-4000-8000-000000000001';
  cali constant jsonb := '{"city":"Cali","unit":"m2","amount_cop":"74400","valid_from":"2027-01-01","valid_until":"2028-01-01","test":true}';
  bogota constant jsonb := '{"city":"Bogotá","unit":"m2","amount_cop":"90000","valid_from":"2027-01-01","valid_until":"2028-01-01"}';
  r jsonb; v text; kept uuid;
begin
  if public.get_catalog_reference_prices(advisor,batch,5)->>'status' <> 'forbidden' then raise exception 'advisor read the editor'; end if;
  if public.get_catalog_reference_prices(admin,batch,6)->>'status' <> 'not_found' then raise exception 'unknown reference accepted'; end if;
  r := public.get_catalog_reference_prices(admin,batch,5);
  v := r->>'version';
  if jsonb_array_length(r->'prices') <> 2 or r->'prices'->1 <> cali then raise exception 'current prices: %',r; end if;

  if public.publish_catalog_reference_prices(advisor,batch,5,v,'[]')->>'status' <> 'forbidden' then raise exception 'advisor changed prices'; end if;
  if public.publish_catalog_reference_prices(admin,batch,5,'otra',jsonb_build_array(bogota,cali))->>'status' <> 'version_conflict'
    then raise exception 'stale version accepted'; end if;
  foreach r in array array[
    jsonb_build_array(bogota || '{"amount_cop":"0"}'), jsonb_build_array(bogota || '{"amount_cop":"85.000"}'),
    jsonb_build_array(bogota || '{"city":" "}'), jsonb_build_array(bogota || '{"valid_until":"2027-01-01"}'),
    jsonb_build_array(bogota || '{"valid_from":"2027-02-30"}'), jsonb_build_array(bogota - 'unit'),
    jsonb_build_array(bogota, cali || '{"unit":"ml"}'), '{}'::jsonb] loop
    if public.publish_catalog_reference_prices(admin,batch,5,v,r)->>'status' <> 'invalid_price' then raise exception 'invalid price accepted: %',r; end if;
  end loop;
  if public.publish_catalog_reference_prices(admin,batch,5,v,jsonb_build_array(bogota,bogota || '{"amount_cop":"91000"}'))->>'status' <> 'price_overlap'
    then raise exception 'overlap accepted'; end if;
  if public.get_catalog_reference_prices(admin,batch,5)->>'version' <> v then raise exception 'a rejected change touched the prices'; end if;

  select id into kept from public.catalog_reference_prices where batch_id = batch and city = 'Cali';
  r := public.publish_catalog_reference_prices(admin,batch,5,v,jsonb_build_array(cali,bogota));
  if r->>'status' <> 'ok' or r->>'version' = v or r->'prices'->0 <> (bogota || '{"test":false}') or r->'prices'->1 <> cali
    then raise exception 'publication failed: %',r; end if;
  if not exists(select 1 from public.catalog_reference_prices where id = kept and status = 'published' and created_by is null)
    then raise exception 'an untouched price was replaced'; end if;
  if not exists(select 1 from public.catalog_reference_prices where batch_id = batch and city = 'Bogotá' and amount_minor = 78400 and status = 'retired')
    then raise exception 'the previous price was lost'; end if;
  if not exists(select 1 from public.catalog_reference_prices where batch_id = batch and city = 'Bogotá' and amount_minor = 90000 and created_by = admin and not is_test)
    then raise exception 'author or test mark is wrong'; end if;

  -- Confirmar un precio de prueba sin cambiar el importe.
  r := public.publish_catalog_reference_prices(admin,batch,5,r->>'version',jsonb_build_array(bogota,cali || '{"test":false}'));
  if r->'prices'->1->>'test' <> 'false' then raise exception 'test price not confirmed: %',r; end if;
  r := public.publish_catalog_reference_prices(admin,batch,5,r->>'version','[]');
  if r->>'status' <> 'ok' or r->'prices' <> '[]'::jsonb then raise exception 'prices not withdrawn: %',r; end if;
end $$;
do $$ begin
  update public.catalog_reference_prices set amount_minor = 1;
  raise exception 'service role can rewrite an amount';
exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  if has_function_privilege('authenticated','public.publish_catalog_reference_prices(uuid,uuid,integer,text,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.get_catalog_reference_prices(uuid,uuid,integer)','EXECUTE')
    then raise exception 'price editor exposed to users'; end if;
end $$;
rollback;
\echo 'PASS: catalog price editor role, version, validation, history and test mark'
