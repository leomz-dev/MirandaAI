-- Only an administrator may promote a reviewed canonical product draft.
-- The service key is not sufficient authorization: p_actor_id is checked here.
grant select, update on public.catalog_products to service_role;
grant select, insert on public.price_versions to service_role;
grant select on public.workspace_private_drafts, public.image_assets to service_role;
create or replace function public.publish_catalog_product_draft(
  p_actor_id uuid, p_owner_id uuid, p_product_id uuid, p_expected_revision bigint
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  d public.workspace_private_drafts;
  p public.catalog_products;
  v_count integer;
begin
  if not public.is_admin(p_actor_id) then
    return jsonb_build_object('status','forbidden');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_product_id::text, 0));
  select * into d from public.workspace_private_drafts
    where owner_id = p_owner_id and kind = 'catalog_product' and draft_key = p_product_id::text for update;
  if not found then return jsonb_build_object('status','draft_not_found'); end if;
  if d.revision <> p_expected_revision then return jsonb_build_object('status','revision_conflict'); end if;
  select * into p from public.catalog_products where id = p_product_id for update;
  if not found then return jsonb_build_object('status','product_not_found'); end if;
  if p.status <> 'draft' then return jsonb_build_object('status','product_not_draft'); end if;
  if nullif(pg_catalog.btrim(p.sku),'') is null
     or nullif(pg_catalog.btrim(d.payload->>'name'),'') is null
     or nullif(pg_catalog.btrim(d.payload->>'category'),'') is null
     or p.unit not in ('unit','m2','ml') then
    return jsonb_build_object('status','invalid_product');
  end if;
  if not exists (
    select 1 from public.image_assets a
    where a.product_id = p_product_id and a.role = 'product_reference' and a.status = 'approved'
  ) then return jsonb_build_object('status','approved_image_required'); end if;
  if pg_catalog.jsonb_typeof(d.payload->'prices') <> 'array'
     or pg_catalog.jsonb_array_length(d.payload->'prices') = 0 then
    return jsonb_build_object('status','price_required');
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_to_recordset(d.payload->'prices')
      as x(city text, unit text, amount_cop text, valid_from text, valid_until text)
    where nullif(pg_catalog.btrim(x.city),'') is null or x.unit <> p.unit
      or x.amount_cop !~ '^(0|[1-9][0-9]{0,11})$'
      or x.valid_from !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or x.valid_until !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  ) then return jsonb_build_object('status','invalid_price'); end if;
  -- Published price periods cannot be changed, including by this operation.
  if exists (
    select 1 from pg_catalog.jsonb_to_recordset(d.payload->'prices')
      as x(city text, unit text, amount_cop text, valid_from date, valid_until date)
    join public.price_versions v on v.product_id = p_product_id and v.city = x.city
      and v.currency = 'COP' and v.status = 'published'
      and pg_catalog.daterange(v.valid_from,v.valid_until,'[)') && pg_catalog.daterange(x.valid_from,x.valid_until,'[)')
  ) then return jsonb_build_object('status','price_overlap'); end if;
  update public.catalog_products set
    name = pg_catalog.btrim(d.payload->>'name'),
    category = pg_catalog.btrim(d.payload->>'category'),
    material = coalesce(pg_catalog.btrim(d.payload->>'material'),''),
    finish = coalesce(pg_catalog.btrim(d.payload->>'finish'),''),
    dimensions = coalesce(pg_catalog.btrim(d.payload->>'dimensions'),''),
    status = 'published'
  where id = p_product_id;
  insert into public.price_versions(product_id,city,currency,unit_amount_minor,minor_unit_scale,unit,valid_from,valid_until,status)
    select p_product_id, pg_catalog.btrim(x.city), 'COP', x.amount_cop::bigint, 0,
      x.unit, x.valid_from, x.valid_until, 'published'
    from pg_catalog.jsonb_to_recordset(d.payload->'prices')
      as x(city text, unit text, amount_cop text, valid_from date, valid_until date);
  get diagnostics v_count = row_count;
  return jsonb_build_object('status','published','product_id',p_product_id,'price_count',v_count);
end $$;
revoke all on function public.publish_catalog_product_draft(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.publish_catalog_product_draft(uuid,uuid,uuid,bigint) to service_role;

create function public.list_catalog_draft_candidates(p_actor_id uuid,p_offset integer default 0)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_items jsonb;
begin
 if not public.is_admin(p_actor_id) then return jsonb_build_object('status','forbidden'); end if;
 if p_offset is null or p_offset < 0 or p_offset > 10000 then
   return jsonb_build_object('status','invalid_offset');
 end if;
 select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'product_id', q.id, 'sku', q.sku, 'name', q.name, 'unit', q.unit,
   'owner_id', q.owner_id, 'revision', q.revision, 'draft', q.payload,
   'approved_image_count', q.image_count
 ) order by q.updated_at desc, q.id), '[]'::jsonb) into v_items
 from (
   select p.id,p.sku,p.name,p.unit,d.owner_id,d.revision,d.payload,d.updated_at,
     (select count(*) from public.image_assets a where a.product_id=p.id
      and a.role='product_reference' and a.status='approved') as image_count
   from public.workspace_private_drafts d
   join public.catalog_products p on p.id::text=d.draft_key and p.status='draft'
   where d.kind='catalog_product'
   order by d.updated_at desc,p.id
   offset p_offset limit 25
 ) q;
 return jsonb_build_object('status','ok','items',v_items,
   'next_offset',case when pg_catalog.jsonb_array_length(v_items)=25 then p_offset+25 else null end);
end $$;
revoke all on function public.list_catalog_draft_candidates(uuid,integer) from public,anon,authenticated;
grant execute on function public.list_catalog_draft_candidates(uuid,integer) to service_role;
