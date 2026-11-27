-- Commercial engine only: city transport rates and immutable quotation snapshots.
-- No catalog publication, AI provider or render activation happens here.
create table public.transport_rates (
 id uuid primary key default gen_random_uuid(),
 city text not null check(length(btrim(city)) > 0),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 amount_minor bigint not null check(amount_minor between 0 and 9007199254740991),
 minor_unit_scale smallint not null check(minor_unit_scale between 0 and 4),
 valid_from date not null,
 valid_until date not null check(valid_until > valid_from),
 status text not null default 'draft' check(status in ('draft','published','retired')),
 created_at timestamptz not null default now(),
 exclude using gist (city with =, currency with =, daterange(valid_from,valid_until,'[)') with &&) where (status='published')
);
create index transport_lookup_idx on public.transport_rates(city,valid_from) where status='published';
-- Published transport schedules are immutable, same rule as published prices.
create trigger transport_rates_immutable before update or delete on public.transport_rates for each row execute function miranda_private.protect_published_price();
alter table public.transport_rates enable row level security;
revoke all on public.transport_rates from public,anon,authenticated;
grant select,insert,update on public.transport_rates to service_role;
-- The engine reads published catalog and prices with the service key, so grant it
-- explicitly instead of relying on hosted default privileges.
grant select on public.catalog_products,public.price_versions to service_role;

create sequence public.quotation_folio_seq start 1;
grant usage,select on sequence public.quotation_folio_seq to service_role;

-- Issued quotations keep their own frozen snapshot: reopening never re-reads prices.
create table public.quotations (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid not null,
 idempotency_key uuid not null,
 folio text not null default ('COT-' || to_char(now(),'YYYY') || '-' || lpad(nextval('public.quotation_folio_seq')::text,5,'0')),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and octet_length(snapshot::text) <= 65536),
 created_at timestamptz not null default now(),
 unique (owner_id,idempotency_key),
 foreign key (project_id,owner_id) references public.projects(id,owner_id) on delete cascade
);
create index quotations_owner_idx on public.quotations(owner_id,created_at desc);
create index quotations_project_idx on public.quotations(project_id);
alter table public.quotations enable row level security;
-- No update/delete grant: issued quotations are append-only by design.
revoke all on public.quotations from public,anon,authenticated;
grant select,insert on public.quotations to service_role;

create function public.issue_quotation(p_owner_id uuid,p_project_id uuid,p_idempotency_key uuid,p_snapshot jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_project public.projects;v_existing public.quotations;v_row public.quotations;
begin
 if p_owner_id is null or p_project_id is null or p_idempotency_key is null or p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or octet_length(p_snapshot::text)>65536 then
  return jsonb_build_object('status','validation_error');
 end if;
 select * into v_project from public.projects where id=p_project_id and owner_id=p_owner_id;
 if not found then return jsonb_build_object('status','not_found');end if;
 select * into v_existing from public.quotations where owner_id=p_owner_id and idempotency_key=p_idempotency_key;
 if found then
  if v_existing.snapshot=p_snapshot then return jsonb_build_object('status','replayed','record',to_jsonb(v_existing));end if;
  return jsonb_build_object('status','idempotency_conflict');
 end if;
 insert into public.quotations(owner_id,project_id,idempotency_key,snapshot)
 values (p_owner_id,p_project_id,p_idempotency_key,p_snapshot) returning * into v_row;
 return jsonb_build_object('status','issued','record',to_jsonb(v_row));
end $$;
revoke all on function public.issue_quotation(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.issue_quotation(uuid,uuid,uuid,jsonb) to service_role;
