-- Crear, corregir, eliminar y recuperar referencias del catálogo en revisión desde la aplicación.
-- La tabla nació al importar el Excel, fuera de las migraciones: una base nueva la crea aquí igual.
create table if not exists public.catalog_import_staging (
  batch_id uuid not null,
  sheet text not null constraint catalog_import_staging_sheet_check check (sheet = '02_PRODUCTOS'),
  source_row smallint not null,
  source_file text not null,
  source_sha256 text not null constraint catalog_import_staging_source_sha256_check check (source_sha256 ~ '^[0-9a-f]{64}$'),
  product_data jsonb not null constraint catalog_import_staging_product_data_check check (
    jsonb_typeof(product_data) = 'object' and product_data ?& array['ID_Producto','Nombre_Comercial','Espacio_Principal',
      'Categoria','Material','Acabado_Color','Medidas_cm','Unidad_Venta','Tipo_Elemento_IA','Accion_IA',
      'Descripcion_Visual_IA','Archivo_Foto','Archivo_Textura'] and not product_data ? 'Precio_Base_COP'),
  imported_at timestamptz not null default now(),
  primary key (batch_id, sheet, source_row)
);
alter table public.catalog_import_staging enable row level security;
revoke all on public.catalog_import_staging from public, anon, authenticated;
grant select, insert, update on public.catalog_import_staging to service_role;

-- El Excel ocupaba las filas 2 a 162. El identificador admite cuatro cifras.
alter table public.catalog_import_staging
  drop constraint if exists catalog_import_staging_source_row_check,
  add constraint catalog_import_staging_source_row_check check (source_row between 2 and 9999),
  -- Solo la llevan las creadas en la aplicación. Reconoce un reintento: sin respuesta, la creación se repite.
  add column request_id uuid unique,
  add column created_by uuid references auth.users(id) on delete set null,
  -- Eliminada: deja de ofrecerse, pero los ambientes que ya la tienen la siguen leyendo y cotizando.
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users(id) on delete set null;

-- La ficha tal como la guarda el catálogo, o nulo si le falta algo.
create function public.catalog_reference_data(p_details jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = '' as $$
begin
  if p_details is null or pg_catalog.jsonb_typeof(p_details) <> 'object'
     or coalesce(pg_catalog.btrim(p_details->>'name'),'') = '' or coalesce(pg_catalog.btrim(p_details->>'category'),'') = ''
     or pg_catalog.upper(pg_catalog.btrim(coalesce(p_details->>'sku',''))) !~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'
     or coalesce(pg_catalog.jsonb_typeof(p_details->'spaces'),'') <> 'array'
     or pg_catalog.jsonb_array_length(p_details->'spaces') not between 1 and 20
     or pg_catalog.length(p_details::text) > 8000 then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'ID_Producto', pg_catalog.upper(pg_catalog.btrim(p_details->>'sku')),
    'Nombre_Comercial', pg_catalog.btrim(p_details->>'name'),
    'Categoria', pg_catalog.btrim(p_details->>'category'),
    'Material', pg_catalog.btrim(coalesce(p_details->>'material','')),
    'Acabado_Color', pg_catalog.btrim(coalesce(p_details->>'finish','')),
    'Medidas_cm', pg_catalog.btrim(coalesce(p_details->>'dimensions','')),
    -- El Excel solo admite un ambiente por referencia; aquí pueden ser varios.
    'Espacio_Principal', p_details->'spaces'->>0,
    'Espacios', p_details->'spaces',
    'Accion_IA', case when p_details->>'surface' = 'true' then 'Reemplazar_Superficie' else 'Sustituir_Objeto' end);
end $$;

-- Una referencia con sus precios, su versión y los ambientes que la usan.
create function public.get_catalog_reference(p_actor_id uuid, p_batch_id uuid, p_source_row integer)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_prices jsonb; v_row public.catalog_import_staging; v_id text := p_batch_id::text || ':' || p_source_row::text;
begin
  v_prices := public.get_catalog_reference_prices(p_actor_id, p_batch_id, p_source_row);
  if v_prices->>'status' <> 'ok' then return v_prices; end if;
  select * into v_row from public.catalog_import_staging s where s.batch_id = p_batch_id and s.source_row = p_source_row;
  return pg_catalog.jsonb_build_object('status','ok', 'id', v_id,
    'version', pg_catalog.md5(v_row.product_data::text || (v_prices->>'version') || coalesce(v_row.archived_at::text,'')),
    'created', v_row.request_id is not null,
    'archived', v_row.archived_at is not null,
    'details', pg_catalog.jsonb_build_object(
      'sku', coalesce(v_row.product_data->>'ID_Producto',''), 'name', coalesce(v_row.product_data->>'Nombre_Comercial',''),
      'category', coalesce(v_row.product_data->>'Categoria',''), 'material', coalesce(v_row.product_data->>'Material',''),
      'finish', coalesce(v_row.product_data->>'Acabado_Color',''), 'dimensions', coalesce(v_row.product_data->>'Medidas_cm',''),
      'spaces', coalesce(v_row.product_data->'Espacios', pg_catalog.jsonb_build_array(v_row.product_data->>'Espacio_Principal'))),
    'images', (select coalesce(pg_catalog.jsonb_agg(i.storage_key order by i.imported_at, i.id), '[]'::jsonb)
      from public.catalog_image_import_staging i where i.source_filename = v_row.product_data->>'Archivo_Foto'),
    'rooms', (select count(*) from public.room_configuration_drafts d
      where d.snapshot->'selection' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('product_id', v_id))),
    'prices', v_prices->'prices');
end $$;

-- Corrige una referencia creada en la aplicación. La ficha, la foto y los precios cambian juntos o no cambia nada.
-- Las importadas no pasan por aquí: su ficha se edita en privado.
create function public.update_catalog_reference(
  p_actor_id uuid, p_batch_id uuid, p_source_row integer, p_expected_version text, p_details jsonb, p_photo jsonb, p_prices jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_current jsonb; v_data jsonb; v_prices jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_batch_id::text || ':' || p_source_row::text, 0));
  v_current := public.get_catalog_reference(p_actor_id, p_batch_id, p_source_row);
  if v_current->>'status' <> 'ok' then return v_current; end if;
  if not (v_current->>'created')::boolean then return pg_catalog.jsonb_build_object('status','not_found'); end if;
  if (v_current->>'archived')::boolean then return pg_catalog.jsonb_build_object('status','archived'); end if;
  if v_current->>'version' is distinct from p_expected_version then
    return pg_catalog.jsonb_build_object('status','version_conflict');
  end if;
  v_data := public.catalog_reference_data(p_details);
  if v_data is null then return pg_catalog.jsonb_build_object('status','invalid_reference'); end if;

  if p_photo is not null then
    insert into public.catalog_image_import_staging
      (source_file_id, source_filename, sha256, size_bytes, bucket_id, storage_key, source_rows, match_status, duplicate_content)
    values ('app:' || (p_photo->>'filename'), p_photo->>'filename', p_photo->>'sha256', (p_photo->>'size_bytes')::bigint,
      'catalog-reference-staging', p_photo->>'storage_key', array[p_source_row]::smallint[], 'matched', false)
    on conflict do nothing;
    v_data := v_data || pg_catalog.jsonb_build_object('Archivo_Foto', p_photo->>'filename');
  end if;
  -- El código no cambia: los ambientes lo guardan y la cotización lo compara.
  update public.catalog_import_staging s set product_data = s.product_data || (v_data - 'ID_Producto')
  where s.batch_id = p_batch_id and s.source_row = p_source_row;

  v_prices := public.publish_catalog_reference_prices(p_actor_id, p_batch_id, p_source_row,
    public.get_catalog_reference_prices(p_actor_id, p_batch_id, p_source_row)->>'version', p_prices);
  if v_prices->>'status' <> 'ok' then
    raise exception using errcode = 'MI001', message = v_prices->>'status';
  end if;
  return public.get_catalog_reference(p_actor_id, p_batch_id, p_source_row);
exception
  when sqlstate 'MI001' then return pg_catalog.jsonb_build_object('status', sqlerrm);
end $$;

create function public.create_catalog_reference(
  p_actor_id uuid, p_request_id uuid, p_details jsonb, p_photo jsonb, p_prices jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  -- Lote propio de la aplicación, aparte del Excel.
  c_batch constant uuid := 'ca7a1060-0000-4000-8000-000000000001';
  v_row public.catalog_import_staging; v_data jsonb; v_number integer; v_result jsonb;
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  v_data := public.catalog_reference_data(p_details);
  if v_data is null or p_request_id is null then return pg_catalog.jsonb_build_object('status','invalid_reference'); end if;
  -- De una en una: dos personas no pueden quedarse con el mismo código ni con la misma fila.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('create_catalog_reference', 0));
  select * into v_row from public.catalog_import_staging s where s.request_id = p_request_id;
  if v_row.request_id is not null and v_row.created_by is distinct from p_actor_id then
    return pg_catalog.jsonb_build_object('status','invalid_reference');
  end if;
  -- El código de una eliminada sigue siendo suyo: puede recuperarse.
  if exists (select 1 from public.catalog_import_staging s
      where pg_catalog.upper(pg_catalog.btrim(s.product_data->>'ID_Producto')) = v_data->>'ID_Producto'
        and s.request_id is distinct from p_request_id)
     or exists (select 1 from public.catalog_products p where pg_catalog.upper(pg_catalog.btrim(p.sku)) = v_data->>'ID_Producto') then
    return pg_catalog.jsonb_build_object('status','sku_exists');
  end if;
  if v_row.request_id is not null then
    v_number := v_row.source_row;
    update public.catalog_import_staging s
      set product_data = s.product_data || pg_catalog.jsonb_build_object('ID_Producto', v_data->>'ID_Producto')
    where s.request_id = p_request_id and s.archived_at is null;
  else
    select coalesce(max(s.source_row), 1) + 1 into v_number from public.catalog_import_staging s where s.batch_id = c_batch;
    insert into public.catalog_import_staging
      (batch_id, sheet, source_row, source_file, source_sha256, product_data, request_id, created_by)
    values (c_batch, '02_PRODUCTOS', v_number, 'miranda-app',
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_data::text, 'UTF8')), 'hex'),
      '{"Unidad_Venta":null,"Tipo_Elemento_IA":"","Descripcion_Visual_IA":"","Archivo_Foto":"","Archivo_Textura":""}'::jsonb || v_data,
      p_request_id, p_actor_id);
  end if;
  v_result := public.update_catalog_reference(p_actor_id, c_batch, v_number,
    public.get_catalog_reference(p_actor_id, c_batch, v_number)->>'version', p_details, p_photo, p_prices);
  if v_result->>'status' <> 'ok' then
    raise exception using errcode = 'MI001', message = v_result->>'status';
  end if;
  return v_result;
exception
  when sqlstate 'MI001' then return pg_catalog.jsonb_build_object('status', sqlerrm);
end $$;

-- Eliminar no borra: se puede recuperar y lo ya elegido no se rompe.
create function public.set_catalog_reference_archived(p_actor_id uuid, p_batch_id uuid, p_source_row integer, p_archived boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_admin(p_actor_id) then return pg_catalog.jsonb_build_object('status','forbidden'); end if;
  update public.catalog_import_staging s
    set archived_at = case when p_archived then pg_catalog.now() end, archived_by = case when p_archived then p_actor_id end
  where s.batch_id = p_batch_id and s.source_row = p_source_row and (s.archived_at is not null) is distinct from p_archived;
  return public.get_catalog_reference(p_actor_id, p_batch_id, p_source_row);
end $$;

revoke all on function public.catalog_reference_data(jsonb) from public, anon, authenticated;
revoke all on function public.get_catalog_reference(uuid,uuid,integer) from public, anon, authenticated;
revoke all on function public.create_catalog_reference(uuid,uuid,jsonb,jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.update_catalog_reference(uuid,uuid,integer,text,jsonb,jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.set_catalog_reference_archived(uuid,uuid,integer,boolean) from public, anon, authenticated;
grant execute on function public.catalog_reference_data(jsonb) to service_role;
grant execute on function public.get_catalog_reference(uuid,uuid,integer) to service_role;
grant execute on function public.create_catalog_reference(uuid,uuid,jsonb,jsonb,jsonb) to service_role;
grant execute on function public.update_catalog_reference(uuid,uuid,integer,text,jsonb,jsonb,jsonb) to service_role;
grant execute on function public.set_catalog_reference_archived(uuid,uuid,integer,boolean) to service_role;
