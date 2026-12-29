begin;
insert into public.builders(id,name) values ('16000000-0000-4000-8000-000000000201','Constructora Precios');
insert into public.builder_projects(id,builder_id,name) values ('17000000-0000-4000-8000-000000000201','16000000-0000-4000-8000-000000000201','Torre Precios');
insert into public.builder_project_units(builder_project_id,area_m2) values ('17000000-0000-4000-8000-000000000201',71.5);
insert into public.user_roles(user_id,role) values('00000000-0000-4000-8000-000000000001','administrador')
  on conflict (user_id) do update set role = excluded.role;
delete from public.finish_prices;
delete from public.obra_gris_area_prices;
insert into public.finish_prices(item,finish,city,amount_minor,valid_from,valid_until,status,is_test) values
  ('muros','estucado_liso','Cali',29800,'2027-01-01','2028-01-01','published',true),
  ('cielo_raso','estuco','Cali',33500,'2027-01-01','2028-01-01','published',true),
  ('cielo_raso','estuco','Bogotá',36000,'2027-01-01','2028-01-01','published',true);
insert into public.obra_gris_area_prices(area_m2,item,finish,city,amount_minor,valid_from,valid_until,status,is_test) values
  (71.5,'piso','porcelanato','Cali',4700000,'2027-01-01','2028-01-01','published',true),
  (60,'piso','porcelanato','Cali',4100000,'2027-01-01','2028-01-01','published',true);
set local role service_role;
do $$
declare
  admin constant uuid := '00000000-0000-4000-8000-000000000001';
  advisor constant uuid := '00000000-0000-4000-8000-000000000002';
  stucco constant jsonb := '{"item":"muros","finish":"estucado_liso","amount_cop":"31000","valid_from":"2027-01-01","valid_until":"2028-01-01"}';
  ceiling constant jsonb := '{"item":"cielo_raso","finish":"estuco","amount_cop":"33500","valid_from":"2027-01-01","valid_until":"2028-01-01","test":true}';
  floor constant jsonb := '{"item":"piso","finish":"porcelanato","amount_cop":"5000000","valid_from":"2027-01-01","valid_until":"2028-01-01"}';
  r jsonb; bad jsonb; v text; kept uuid;
begin
  if public.get_base_finish_prices(advisor,'Cali',null)->>'status' <> 'forbidden' then raise exception 'advisor read the editor'; end if;
  if public.get_base_finish_prices(admin,'Cali',72)->>'status' <> 'not_found' then raise exception 'unknown area accepted'; end if;
  r := public.get_base_finish_prices(admin,'Cali',null);
  v := r->>'version';
  if r->>'status' <> 'ok' or jsonb_array_length(r->'prices') <> 2 or r->'prices'->0 <> ceiling then raise exception 'current prices: %',r; end if;

  if public.publish_base_finish_prices(advisor,'Cali',null,v,'[]')->>'status' <> 'forbidden' then raise exception 'advisor changed prices'; end if;
  if public.publish_base_finish_prices(admin,'Cali',null,'otra',jsonb_build_array(stucco))->>'status' <> 'version_conflict' then raise exception 'stale version accepted'; end if;
  foreach bad in array array[
    jsonb_build_array(stucco || '{"amount_cop":"0"}'), jsonb_build_array(stucco || '{"amount_cop":"31.000"}'),
    jsonb_build_array(stucco || '{"item":"otro"}'), jsonb_build_array(stucco || '{"finish":"Con espacios"}'), jsonb_build_array(stucco - 'item'),
    jsonb_build_array(stucco || '{"valid_until":"2027-01-01"}'), jsonb_build_array(stucco || '{"valid_from":"2027-02-30"}'),
    -- El piso solo tiene precio cerrado por metraje.
    jsonb_build_array(floor), '{}'::jsonb] loop
    if public.publish_base_finish_prices(admin,'Cali',null,v,bad)->>'status' <> 'invalid_price' then raise exception 'invalid price accepted: %',bad; end if;
  end loop;
  if public.publish_base_finish_prices(admin,'Cali',null,v,jsonb_build_array(stucco,stucco || '{"amount_cop":"32000"}'))->>'status' <> 'price_overlap' then raise exception 'overlap accepted'; end if;
  if public.get_base_finish_prices(admin,'Cali',null)->>'version' <> v then raise exception 'a rejected change touched the prices'; end if;

  -- Cambia el estucado de Cali: el cielo raso, Bogotá y la Obra gris siguen igual.
  select id into kept from public.finish_prices where city = 'Cali' and item = 'cielo_raso';
  r := public.publish_base_finish_prices(admin,'Cali',null,v,jsonb_build_array(ceiling,stucco));
  if r->>'status' <> 'ok' or r->>'version' = v or r->'prices' <> jsonb_build_array(ceiling,stucco || '{"test":false}') then raise exception 'publication failed: %',r; end if;
  if not exists(select 1 from public.finish_prices where id = kept and status = 'published' and created_by is null) then raise exception 'an untouched price was replaced'; end if;
  if not exists(select 1 from public.finish_prices where city = 'Cali' and amount_minor = 29800 and status = 'retired') then raise exception 'the previous price was lost'; end if;
  if not exists(select 1 from public.finish_prices where city = 'Cali' and amount_minor = 31000 and created_by = admin and not is_test) then raise exception 'author or test mark is wrong'; end if;
  if not exists(select 1 from public.finish_prices where city = 'Bogotá' and status = 'published') then raise exception 'another city changed'; end if;
  if (select count(*) from public.obra_gris_area_prices where status = 'published') <> 2 then raise exception 'area prices changed'; end if;

  -- Por metraje: solo cambia ese metraje.
  r := public.get_base_finish_prices(admin,'Cali',71.5);
  if r->'prices'->0->>'amount_cop' <> '4700000' then raise exception 'area prices: %',r; end if;
  r := public.publish_base_finish_prices(admin,'Cali',71.5,r->>'version',jsonb_build_array(floor));
  if r->'prices' <> jsonb_build_array(floor || '{"test":false}') then raise exception 'area publication failed: %',r; end if;
  if not exists(select 1 from public.obra_gris_area_prices where area_m2 = 60 and amount_minor = 4100000 and status = 'published') then raise exception 'another area changed'; end if;
  if not exists(select 1 from public.obra_gris_area_prices where area_m2 = 71.5 and amount_minor = 4700000 and status = 'retired') then raise exception 'the previous area price was lost'; end if;
  r := public.publish_base_finish_prices(admin,'Cali',71.5,r->>'version','[]');
  if r->>'status' <> 'ok' or r->'prices' <> '[]'::jsonb then raise exception 'prices not withdrawn: %',r; end if;
end $$;
do $$ begin
  update public.finish_prices set amount_minor = 1;
  raise exception 'service role can rewrite an amount';
exception when insufficient_privilege then null; end $$;
do $$ begin
  update public.obra_gris_area_prices set amount_minor = 1;
  raise exception 'service role can rewrite an area amount';
exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  if has_function_privilege('authenticated','public.publish_base_finish_prices(uuid,text,numeric,text,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.get_base_finish_prices(uuid,text,numeric)','EXECUTE')
    then raise exception 'base finish editor exposed to users'; end if;
end $$;
rollback;
\echo 'PASS: base finish prices role, version, validation, history, city and area scope'
