begin;
insert into public.user_roles(user_id,role) values('00000000-0000-4000-8000-000000000001','administrador')
  on conflict (user_id) do update set role = excluded.role;
-- Una referencia importada del Excel, elegida ya en un ambiente.
insert into public.catalog_import_staging(batch_id,sheet,source_row,source_file,source_sha256,product_data) values
  ('87000000-0000-4000-8000-000000000001','02_PRODUCTOS',2,'catalogo.xlsx',repeat('a',64),
   '{"ID_Producto":"PIS-001 ","Nombre_Comercial":"Piso importado","Espacio_Principal":"Baños (los 2)","Categoria":"Piso","Material":"Gres","Acabado_Color":null,"Medidas_cm":"60x60","Unidad_Venta":"m2","Tipo_Elemento_IA":"","Accion_IA":"Reemplazar_Superficie","Descripcion_Visual_IA":"","Archivo_Foto":"a.jpg","Archivo_Textura":""}');
insert into public.projects(id,owner_id,name,client,city,base_date) values
  ('87000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-000000000002','Prueba','Prueba','Cali','2026-12-28');
insert into public.project_visits(id,project_id,owner_id,name,space) values
  ('87000000-0000-4000-8000-0000000000b1','87000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-000000000002','Baño','Baño');
insert into public.room_configuration_drafts(room_id,owner_id,revision,source_revision,snapshot) values
  ('87000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-000000000002',1,1,
   '{"selection":[{"product_id":"87000000-0000-4000-8000-000000000001:2","target":"Piso"},{"product_id":"87000000-0000-4000-8000-000000000001:2","target":"Paredes"}]}');

set local role service_role;
do $$
declare
  admin constant uuid := '00000000-0000-4000-8000-000000000001';
  advisor constant uuid := '00000000-0000-4000-8000-000000000002';
  imported constant uuid := '87000000-0000-4000-8000-000000000001';
  request constant uuid := '87000000-0000-4000-8000-0000000000c1';
  details constant jsonb := '{"sku":"PIS-020","name":"Piso nuevo","category":"Piso","material":"Porcelanato","finish":"Beige","dimensions":"60 x 60","spaces":["Cocina","Baño"],"surface":true}';
  photo constant jsonb := '{"filename":"nueva.jpg","storage_key":"app/nueva.jpg","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","size_bytes":10}';
  price constant jsonb := '{"city":"Cali","unit":"m2","amount_cop":"74400","valid_from":"2027-01-01","valid_until":"2028-01-01"}';
  r jsonb; again jsonb; bad jsonb; b uuid; n integer; v text;
begin
  -- Solo un administrador, y nada se crea a medias.
  if public.create_catalog_reference(advisor,request,details,null,'[]')->>'status' <> 'forbidden' then raise exception 'advisor created'; end if;
  if public.create_catalog_reference(admin,request,details,null,jsonb_build_array(price || '{"amount_cop":"0"}'))->>'status' <> 'invalid_price'
    then raise exception 'invalid price accepted'; end if;
  foreach bad in array array[details || '{"name":" "}', details || '{"category":""}', details || '{"sku":"con espacio"}',
    details || '{"spaces":[]}', details - 'spaces', '[]'::jsonb] loop
    if public.create_catalog_reference(admin,request,bad,null,'[]')->>'status' <> 'invalid_reference' then raise exception 'invalid reference accepted: %',bad; end if;
  end loop;
  -- El código del Excel trae un espacio al final: sigue siendo el mismo.
  if public.create_catalog_reference(admin,request,details || '{"sku":"pis-001"}',null,'[]')->>'status' <> 'sku_exists' then raise exception 'duplicated sku accepted'; end if;
  if exists(select 1 from public.catalog_import_staging where request_id is not null) then raise exception 'a rejected creation left a row'; end if;

  r := public.create_catalog_reference(admin,request,details,photo,jsonb_build_array(price));
  if r->>'status' <> 'ok' or not (r->>'created')::boolean or (r->>'archived')::boolean or (r->>'rooms')::int <> 0
    or r->'details' <> (details - 'surface') or r->'images' <> '["app/nueva.jpg"]'::jsonb or r->'prices'->0->>'amount_cop' <> '74400'
    then raise exception 'creation: %',r; end if;
  b := split_part(r->>'id',':',1); n := split_part(r->>'id',':',2);
  if b = imported or not exists(select 1 from public.catalog_import_staging s where s.batch_id = b and s.source_row = n and s.created_by = admin
    and s.product_data->>'Accion_IA' = 'Reemplazar_Superficie' and s.product_data->>'Espacio_Principal' = 'Cocina') then raise exception 'stored row is wrong'; end if;

  -- La respuesta se perdió y se reintenta con un cambio: la misma referencia, corregida.
  again := public.create_catalog_reference(admin,request,details || '{"name":"Piso corregido","sku":"PIS-021"}',photo,jsonb_build_array(price));
  if again->>'status' <> 'ok' or again->>'id' <> r->>'id' or again->'details'->>'name' <> 'Piso corregido' or again->'details'->>'sku' <> 'PIS-021'
    or (select count(*) from public.catalog_import_staging where batch_id = b) <> 1 then raise exception 'retry duplicated: %',again; end if;
  if public.create_catalog_reference(admin,'87000000-0000-4000-8000-0000000000c2',details || '{"sku":"Pis-021"}',null,'[]')->>'status' <> 'sku_exists'
    then raise exception 'case-insensitive duplicate accepted'; end if;

  -- Corregir: con la versión que se tenía delante, y el código no cambia.
  v := again->>'version';
  if public.update_catalog_reference(admin,b,n,'otra',details,null,'[]')->>'status' <> 'version_conflict'
    or public.update_catalog_reference(admin,b,n,null,details,null,'[]')->>'status' <> 'version_conflict' then raise exception 'stale version accepted'; end if;
  if public.update_catalog_reference(advisor,b,n,v,details,null,'[]')->>'status' <> 'forbidden' then raise exception 'advisor updated'; end if;
  r := public.update_catalog_reference(admin,b,n,v,details || '{"sku":"OTRO-1","name":"Piso final","spaces":["Todos"]}',null,'[]');
  if r->>'status' <> 'ok' or r->>'version' = v or r->'details'->>'sku' <> 'PIS-021' or r->'details'->>'name' <> 'Piso final'
    or r->'details'->'spaces' <> '["Todos"]'::jsonb or r->'images' <> '["app/nueva.jpg"]'::jsonb or r->'prices' <> '[]'::jsonb then raise exception 'update: %',r; end if;
  -- Un precio que no vale deshace también la ficha.
  if public.update_catalog_reference(admin,b,n,r->>'version',details || '{"name":"A medias"}',null,jsonb_build_array(price,price))->>'status' <> 'price_overlap'
    or public.get_catalog_reference(admin,b,n)->'details'->>'name' <> 'Piso final' then raise exception 'half update'; end if;
  -- Las importadas se corrigen en su ficha privada, no aquí.
  if public.update_catalog_reference(admin,imported,2,public.get_catalog_reference(admin,imported,2)->>'version',details,null,'[]')->>'status' <> 'not_found'
    then raise exception 'imported reference rewritten'; end if;

  -- Eliminar y recuperar, también una importada: cuenta ambientes, no líneas.
  r := public.get_catalog_reference(admin,imported,2);
  if (r->>'rooms')::int <> 1 or (r->>'created')::boolean or r->'details'->'spaces' <> '["Baños (los 2)"]'::jsonb or r->'details'->>'finish' <> '' then raise exception 'usage: %',r; end if;
  if public.set_catalog_reference_archived(advisor,imported,2,true)->>'status' <> 'forbidden' then raise exception 'advisor archived'; end if;
  if public.set_catalog_reference_archived(admin,imported,3,true)->>'status' <> 'not_found' then raise exception 'unknown reference archived'; end if;
  r := public.set_catalog_reference_archived(admin,imported,2,true);
  if r->>'status' <> 'ok' or not (r->>'archived')::boolean or (r->>'rooms')::int <> 1 then raise exception 'archive: %',r; end if;
  if not exists(select 1 from public.catalog_import_staging where batch_id = imported and source_row = 2 and archived_by = admin) then raise exception 'archive author lost'; end if;
  if public.create_catalog_reference(admin,'87000000-0000-4000-8000-0000000000c3',details || '{"sku":"PIS-001"}',null,'[]')->>'status' <> 'sku_exists'
    then raise exception 'code of an archived reference reused'; end if;
  if (public.set_catalog_reference_archived(admin,imported,2,false)->>'archived')::boolean then raise exception 'not restored'; end if;

  -- Alguien la eliminó mientras otra persona la corregía.
  r := public.set_catalog_reference_archived(admin,b,n,true);
  if public.update_catalog_reference(admin,b,n,r->>'version',details,null,'[]')->>'status' <> 'archived' then raise exception 'archived reference updated'; end if;
end $$;
reset role;
do $$ declare f text; begin
  foreach f in array array['get_catalog_reference(uuid,uuid,integer)','create_catalog_reference(uuid,uuid,jsonb,jsonb,jsonb)',
    'update_catalog_reference(uuid,uuid,integer,text,jsonb,jsonb,jsonb)','set_catalog_reference_archived(uuid,uuid,integer,boolean)'] loop
    if has_function_privilege('authenticated','public.' || f,'EXECUTE') or has_function_privilege('anon','public.' || f,'EXECUTE')
      then raise exception 'exposed to users: %',f; end if;
  end loop;
  if has_table_privilege('authenticated','public.catalog_import_staging','select') or has_table_privilege('anon','public.catalog_import_staging','insert')
    then raise exception 'catalog table exposed'; end if;
end $$;
rollback;
\echo 'PASS: catalog references create, retry, version, archive, restore and roles'
