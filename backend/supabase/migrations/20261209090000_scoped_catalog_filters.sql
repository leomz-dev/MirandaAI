-- Compatibility is catalog metadata. An unknown scope is not a universal product.
alter table public.catalog_products add column if not exists applicable_spaces text[] not null default '{}';

-- Import only unambiguous product identities, never match on a reused SKU alone.
do $$
begin
  if to_regclass('public.catalog_import_staging') is not null then
    update public.catalog_products p set applicable_spaces = source.spaces
    from (
      select product_data->>'ID_Producto' as sku, product_data->>'Nombre_Comercial' as name,
             array_agg(distinct btrim(product_data->>'Espacio_Principal')) as spaces
      from public.catalog_import_staging
      where nullif(btrim(product_data->>'Espacio_Principal'), '') is not null
      group by 1, 2
    ) source
    where p.sku = source.sku and p.name = source.name and cardinality(p.applicable_spaces) = 0;
  end if;
end $$;

create or replace function public.search_scoped_catalog(
  p_query text default '',
  p_categories text[] default '{}',
  p_spaces text[] default '{}',
  p_material text default '',
  p_finish text default '',
  p_sort text default 'name',
  p_offset integer default 0,
  p_limit integer default 25
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_q text := btrim(coalesce(p_query, ''));
  v_mat text := btrim(coalesce(p_material, ''));
  v_fin text := btrim(coalesce(p_finish, ''));
  v_sort text := coalesce(p_sort, 'name');
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_limit integer := greatest(1, least(coalesce(p_limit, 25), 50));
  v_facets jsonb;
  v_total integer;
  v_items jsonb;
  v_count integer;
begin
  select jsonb_build_object(
    'category', coalesce((
      select jsonb_agg(c order by c)
      from (select distinct category as c from public.catalog_products where status = 'published' and length(btrim(category)) > 0) fc
    ), '[]'::jsonb),
    'material', coalesce((
      select jsonb_agg(m order by m)
      from (select distinct material as m from public.catalog_products where status = 'published' and length(btrim(material)) > 0) fm
    ), '[]'::jsonb),
    'finish', coalesce((
      select jsonb_agg(f order by f)
      from (select distinct finish as f from public.catalog_products where status = 'published' and length(btrim(finish)) > 0) ff
    ), '[]'::jsonb)
  ) into v_facets;

  with matched as (
    select p.id, p.sku, p.name, p.category, p.material, p.finish, p.dimensions, p.unit, p.description
    from public.catalog_products p
    where p.status = 'published'
      and (cardinality(p_categories) = 0 or p.category = any(p_categories))
      and (cardinality(p_spaces) = 0 or p.applicable_spaces && p_spaces)
      and (v_mat = '' or p.material = v_mat)
      and (v_fin = '' or p.finish = v_fin)
      and (
        v_q = ''
        or p.search_document @@ pg_catalog.websearch_to_tsquery('spanish', v_q)
        or pg_catalog.strpos(lower(p.sku), lower(v_q)) > 0
        or pg_catalog.strpos(lower(p.name), lower(v_q)) > 0
        or pg_catalog.strpos(lower(p.material), lower(v_q)) > 0
        or pg_catalog.strpos(lower(p.finish), lower(v_q)) > 0
      )
  ),
  counted as (
    select count(*)::integer as total from matched
  ),
  paged as (
    select m.*
    from matched m
    order by
      case when v_sort = 'sku' then m.sku else m.name end asc,
      m.id asc
    offset v_offset
    limit v_limit
  )
  select
    (select total from counted),
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'sku', p.sku,
          'name', p.name,
          'category', p.category,
          'material', p.material,
          'finish', p.finish,
          'dimensions', p.dimensions,
          'unit', p.unit,
          'description', p.description,
          'prices', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'city', pv.city,
                'unit', pv.unit,
                'amount_cop', pv.unit_amount_minor::text,
                'valid_from', pv.valid_from::text,
                'valid_until', pv.valid_until::text
              )
              order by pv.city asc, pv.valid_from asc
            )
            from public.price_versions pv
            where pv.product_id = p.id and pv.status = 'published'
          ), '[]'::jsonb),
          'image_keys', coalesce((
            select jsonb_agg(ia.storage_key order by ia.created_at asc, ia.id asc)
            from public.image_assets ia
            where ia.product_id = p.id and ia.role = 'product_reference' and ia.status = 'approved'
          ), '[]'::jsonb)
        )
        order by case when v_sort = 'sku' then p.sku else p.name end asc, p.id asc
      )
      from paged p
    ), '[]'::jsonb)
  into v_total, v_items;

  v_count := jsonb_array_length(v_items);
  return jsonb_build_object(
    'total', coalesce(v_total, 0),
    'facets', v_facets,
    'items', v_items,
    'next_offset', case when v_offset + v_count < coalesce(v_total, 0) then v_offset + v_count else null end
  );
end $$;

revoke all on function public.search_scoped_catalog(text, text[], text[], text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.search_scoped_catalog(text, text[], text[], text, text, text, integer, integer) to service_role;
