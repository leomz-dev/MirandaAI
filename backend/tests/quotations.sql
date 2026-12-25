-- Local-only fixture; no remote test rows. Uses an isolated city to avoid the seeded tariffs.
insert into public.projects(id,owner_id,name,client,city,base_date,execution_date) values
('83000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Quotation test','Fixture','TestCity','2026-11-26','2027-06-01');
insert into public.catalog_products(id,sku,name,category,status) values
('84000000-0000-4000-8000-000000000001','QTEST-1','Fixture product','test','published');
insert into public.price_versions(product_id,city,currency,unit_amount_minor,minor_unit_scale,unit,valid_from,valid_until,status) values
('84000000-0000-4000-8000-000000000001','TestCity','COP',100000,0,'m2','2026-01-01','2028-01-01','published');
insert into public.transport_rates(city,currency,amount_minor,minor_unit_scale,valid_from,valid_until,status) values
('TestCity','COP',150000,0,'2026-01-01','2028-01-01','published');
do $$ begin
 if has_table_privilege('authenticated','public.quotations','select') or has_table_privilege('authenticated','public.quotations','insert') then raise exception 'quotations exposed to users'; end if;
 if has_table_privilege('anon','public.transport_rates','select') then raise exception 'transport exposed to anon'; end if;
 if has_function_privilege('anon','public.issue_quotation(uuid,uuid,uuid,jsonb)','execute') or has_function_privilege('authenticated','public.issue_quotation(uuid,uuid,uuid,jsonb)','execute') then raise exception 'issue_quotation exposed'; end if;
 if has_table_privilege('service_role','public.quotations','update') or has_table_privilege('service_role','public.quotations','delete') then raise exception 'quotations are mutable'; end if;
 if not has_table_privilege('service_role','public.catalog_products','select') or not has_table_privilege('service_role','public.price_versions','select') then raise exception 'engine cannot read catalog'; end if;
end $$;
do $$ begin
 begin
 insert into public.transport_rates(city,currency,amount_minor,minor_unit_scale,valid_from,valid_until,status) values ('TestCity','COP',999,0,'2027-01-01','2029-01-01','published');
 raise exception 'overlapping transport allowed'; exception when exclusion_violation then null; end;
 -- Las tarifas sembradas son inventadas y quedan marcadas; las que se publican después nacen como reales.
 if exists(select 1 from public.price_versions v join public.catalog_products p on p.id=v.product_id where p.sku in ('PIS-001','COC-001') and not v.is_test)
  or exists(select 1 from public.transport_rates where city='Barranquilla' and not is_test) then raise exception 'invented rates not marked as test'; end if;
 if exists(select 1 from public.price_versions v join public.catalog_products p on p.id=v.product_id where p.sku='QTEST-1' and v.is_test)
  or exists(select 1 from public.transport_rates where city='TestCity' and is_test) then raise exception 'new rates marked as test'; end if;
 begin update public.transport_rates set amount_minor=1 where city='TestCity' and status='published'; raise exception 'published transport mutated'; exception when check_violation then null; end;
end $$;
set role service_role;
do $$
declare owner uuid:='00000000-0000-4000-8000-000000000001';project uuid:='83000000-0000-4000-8000-000000000001';
 key uuid:='85000000-0000-4000-8000-000000000001';snap jsonb:='{"project":{"id":"83000000-0000-4000-8000-000000000001"},"totals":{"total_minor":"250000"}}';
 r jsonb; first_id text; folio text;
begin
 r:=public.issue_quotation(owner,project,key,snap);
 if r->>'status'<>'issued' then raise exception 'issue failed: %',r; end if;
 first_id:=r->'record'->>'id'; folio:=r->'record'->>'folio';
 if first_id is null or folio is null or folio='' then raise exception 'issued record incomplete'; end if;
 if r->'record'->'snapshot'<>snap then raise exception 'snapshot altered on issue'; end if;
 if (select status from public.quotation_documents where quotation_id=first_id::uuid) <> 'pending' then raise exception 'PDF state missing'; end if;
 r:=public.archive_quotation_pdf(owner,first_id::uuid,'wrong/path.pdf');
 if r->>'status'<>'invalid_key' then raise exception 'wrong PDF key accepted'; end if;
 r:=public.archive_quotation_pdf(owner,first_id::uuid,owner::text||'/'||first_id||'.pdf');
 if r->>'status'<>'archived' then raise exception 'PDF archive transition failed'; end if;
 if (select status from public.quotation_documents where quotation_id=first_id::uuid) <> 'archived' then raise exception 'PDF archive state missing'; end if;
 r:=public.issue_quotation(owner,project,key,snap);
 if r->>'status'<>'replayed' or r->'record'->>'id'<>first_id then raise exception 'replay failed'; end if;
 r:=public.issue_quotation(owner,project,key,snap||'{"note":"different"}');
 if r->>'status'<>'idempotency_conflict' then raise exception 'idempotency conflict not detected'; end if;
 r:=public.issue_quotation('00000000-0000-4000-8000-000000000002',project,'85000000-0000-4000-8000-000000000002',snap);
 if r->>'status'<>'not_found' then raise exception 'cross-owner issue allowed'; end if;
 if (select count(*) from public.quotations where owner_id=owner)<>1 then raise exception 'unexpected quotation count'; end if;
end $$;
reset role;
