-- Local fixtures only: no real catalog data or prices. Checks range boundaries.
insert into public.catalog_products(id,sku,name,category,status) values ('30000000-0000-4000-8000-000000000001','TEST-ONLY','Synthetic','test','published');
insert into public.price_versions(product_id,city,currency,unit_amount_minor,minor_unit_scale,unit,valid_from,valid_until,status) values
('30000000-0000-4000-8000-000000000001','Bogota','COP',100,0,'test','2026-01-01','2027-01-01','published'),
('30000000-0000-4000-8000-000000000001','Bogota','COP',200,0,'test','2028-01-01','2029-01-01','published');
do $$ begin
 begin
 insert into public.price_versions(product_id,city,currency,unit_amount_minor,minor_unit_scale,unit,valid_from,valid_until,status) values ('30000000-0000-4000-8000-000000000001','Bogota','COP',300,0,'test','2028-06-01','2029-06-01','published');
 raise exception 'overlapping price allowed'; exception when exclusion_violation then null; end;
 begin update public.price_versions set unit_amount_minor=999 where status='published'; raise exception 'published mutation allowed'; exception when check_violation then null; end;
 if (select count(*) from public.price_versions where product_id='30000000-0000-4000-8000-000000000001' and daterange(valid_from,valid_until,'[)') @> date '2027-01-01')<>0 then raise exception '2027 fallback'; end if;
 if (select unit_amount_minor from public.price_versions where product_id='30000000-0000-4000-8000-000000000001' and daterange(valid_from,valid_until,'[)') @> date '2028-06-01')<>200 then raise exception 'execution price'; end if;
end $$;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
do $$ declare r jsonb; begin
 r:= public.save_project_draft('10000000-0000-4000-8000-000000000001',2,'Changed','Client','Bogota','2026-11-18','2028-06-01');
 if r->>'status'<>'updated' or r->'record'->>'execution_date'<>'2028-06-01' then raise exception 'execution date %',r; end if;
 -- Legacy call omitting execution date must preserve it.
 r:= public.save_project_draft('10000000-0000-4000-8000-000000000001',3,'Changed','Client','Bogota','2026-11-18');
 if r->'record'->>'execution_date'<>'2028-06-01' then raise exception 'legacy loss %',r; end if;
 begin insert into public.catalog_products(sku,name,category) values ('BAD','x','x'); raise exception 'catalog write allowed'; exception when insufficient_privilege then null; end;
 begin perform 1 from public.image_assets; raise exception 'asset keys visible'; exception when insufficient_privilege then null; end;
end $$;
reset role;
