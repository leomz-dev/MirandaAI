begin;
insert into public.user_roles(user_id,role) values
  ('00000000-0000-4000-8000-000000000001','administrador')
on conflict (user_id) do update set role = excluded.role;
insert into public.catalog_products(id,sku,name,category,unit,status)
values('85000000-0000-4000-8000-000000000001','ADMIN-TEST-001','Original','Pisos','ml','draft');
insert into public.image_assets(owner_id,product_id,role,storage_key,sha256,mime_type,size_bytes,status)
values('00000000-0000-4000-8000-000000000002','85000000-0000-4000-8000-000000000001',
  'product_reference','admin-test/image.png',repeat('a',64),'image/png',100,'approved');
insert into public.workspace_private_drafts(owner_id,kind,draft_key,revision,payload)
values('00000000-0000-4000-8000-000000000002','catalog_product','85000000-0000-4000-8000-000000000001',1,
  '{"name":"Tubo aprobado","category":"Metales","material":"Acero","finish":"Mate","dimensions":"2 m","prices":[{"city":"Bogotá","unit":"ml","amount_cop":"12000","valid_from":"2031-01-01","valid_until":"2032-01-01"}]}');
set local role service_role;
do $$ declare r jsonb; begin
  r := public.list_catalog_draft_candidates('00000000-0000-4000-8000-000000000002',0);
  if r->>'status' <> 'forbidden' then raise exception 'advisor listed drafts: %',r; end if;
  r := public.list_catalog_draft_candidates('00000000-0000-4000-8000-000000000001',0);
  if r->>'status' <> 'ok' or not (r->'items' @> '[{"sku":"ADMIN-TEST-001"}]'::jsonb)
    then raise exception 'admin candidate missing: %',r; end if;
  r := public.publish_catalog_product_draft('00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000002','85000000-0000-4000-8000-000000000001',1);
  if r->>'status' <> 'forbidden' then raise exception 'advisor published product: %',r; end if;
  r := public.publish_catalog_product_draft('00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002','85000000-0000-4000-8000-000000000001',2);
  if r->>'status' <> 'revision_conflict' then raise exception 'stale revision published: %',r; end if;
  r := public.publish_catalog_product_draft('00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002','85000000-0000-4000-8000-000000000001',1);
  if r->>'status' <> 'published' or r->>'price_count' <> '1' then raise exception 'publication failed: %',r; end if;
  if not exists(select 1 from public.catalog_products where sku='ADMIN-TEST-001' and name='Tubo aprobado' and status='published')
    then raise exception 'product missing'; end if;
  if not exists(select 1 from public.price_versions where product_id='85000000-0000-4000-8000-000000000001'
    and unit='ml' and unit_amount_minor=12000 and status='published') then raise exception 'price missing'; end if;
end $$;
reset role;
do $$ begin
  if has_function_privilege('authenticated','public.publish_catalog_product_draft(uuid,uuid,uuid,bigint)','EXECUTE')
    then raise exception 'publication RPC exposed to users'; end if;
  if has_function_privilege('authenticated','public.list_catalog_draft_candidates(uuid,integer)','EXECUTE')
    then raise exception 'candidate RPC exposed to users'; end if;
end $$;
rollback;
\echo 'PASS: admin publication role, revision, atomic product and ml price'
