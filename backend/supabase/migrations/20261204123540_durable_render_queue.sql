-- Queue stays disconnected from the public API until a worker/provider is configured.
alter table public.render_jobs
 add column lease_token uuid,
 add column result_asset_id uuid references public.image_assets(id),
 add column last_error text;
grant select,insert,update on public.render_jobs to service_role;
grant select on public.image_assets to service_role;
grant insert,update on public.image_assets to service_role;

create function public.register_room_photo(
 p_owner_id uuid,p_room_id uuid,p_storage_key text,p_sha256 text,p_mime_type text,p_size_bytes bigint
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_visit public.project_visits; v_asset public.image_assets;
begin
 if p_storage_key !~ ('^'||p_owner_id::text||'/'||p_room_id::text||'/[0-9a-f-]{36}\.(jpg|png)$')
    or p_sha256 !~ '^[a-f0-9]{64}$' or p_mime_type not in ('image/jpeg','image/png')
    or p_size_bytes not between 1 and 12582912 then
   return jsonb_build_object('status','validation_error');
 end if;
 select * into v_visit from public.project_visits where id=p_room_id and owner_id=p_owner_id;
 if not found then return jsonb_build_object('status','not_found'); end if;
 insert into public.image_assets(owner_id,project_id,role,storage_key,sha256,mime_type,size_bytes,status)
 values(p_owner_id,v_visit.project_id,'room_photo',p_storage_key,p_sha256,p_mime_type,p_size_bytes,'verified')
 on conflict(storage_key) do nothing returning * into v_asset;
 if not found then
   select * into v_asset from public.image_assets where storage_key=p_storage_key;
   if v_asset.owner_id<>p_owner_id or v_asset.project_id<>v_visit.project_id
      or v_asset.sha256<>p_sha256 then return jsonb_build_object('status','conflict'); end if;
 end if;
 return jsonb_build_object('status','verified','asset_id',v_asset.id);
end $$;
revoke all on function public.register_room_photo(uuid,uuid,text,text,text,bigint) from public,anon,authenticated;
grant execute on function public.register_room_photo(uuid,uuid,text,text,text,bigint) to service_role;

create table public.render_monthly_budgets (
 owner_id uuid not null references auth.users(id) on delete cascade,
 month_start date not null,
 used integer not null check(used between 0 and 30),
 primary key(owner_id,month_start)
);
alter table public.render_monthly_budgets enable row level security;
revoke all on public.render_monthly_budgets from public,anon,authenticated;
grant select,insert,update on public.render_monthly_budgets to service_role;

create function public.enqueue_render_job(
 p_owner_id uuid,p_room_id uuid,p_source_revision bigint,p_idempotency_key uuid,
 p_fingerprint text,p_snapshot jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_visit public.project_visits; v_config public.room_configuration_drafts;
 v_existing public.render_jobs; v_job public.render_jobs; v_count integer; v_month date;
begin
 if p_owner_id is null or p_room_id is null or p_idempotency_key is null
   or p_source_revision is null or p_source_revision < 1
   or p_fingerprint !~ '^[a-f0-9]{64}$' or p_snapshot is null
   or pg_catalog.jsonb_typeof(p_snapshot->'input_assets') <> 'array'
   or pg_catalog.jsonb_typeof(p_snapshot->'selection') <> 'array'
   or pg_catalog.jsonb_array_length(p_snapshot->'input_assets') not between 1 and 8
   or pg_catalog.jsonb_array_length(p_snapshot->'selection') not between 1 and 20
   or pg_catalog.octet_length(p_snapshot::text)>32768 then
   return jsonb_build_object('status','validation_error');
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text||':'||p_idempotency_key::text,0));
 select * into v_existing from public.render_jobs where owner_id=p_owner_id and idempotency_key=p_idempotency_key;
 if found then
   if v_existing.input_fingerprint=p_fingerprint then
     return jsonb_build_object('status','replayed','job_id',v_existing.id);
   end if;
   return jsonb_build_object('status','idempotency_conflict');
 end if;
 select * into v_visit from public.project_visits where id=p_room_id and owner_id=p_owner_id for update;
 if not found then return jsonb_build_object('status','not_found'); end if;
 if v_visit.revision<>p_source_revision then return jsonb_build_object('status','revision_conflict'); end if;
 select * into v_config from public.room_configuration_drafts where room_id=p_room_id and owner_id=p_owner_id;
 if not found or v_config.source_revision<>p_source_revision then
   return jsonb_build_object('status','configuration_conflict');
 end if;
 -- Every requested product must be published and present in the saved room selection.
 if exists (
   select 1 from pg_catalog.jsonb_array_elements(p_snapshot->'selection') s
   where not exists(select 1 from public.catalog_products p
     where p.id::text=s->>'product_id' and p.status='published')
     or not exists(select 1 from pg_catalog.jsonb_array_elements(v_config.snapshot->'selection') c
       where c->>'product_id'=s->>'product_id')
 ) then return jsonb_build_object('status','invalid_selection'); end if;
 -- Assets are checked again in the same transaction as the quota reservation.
 select count(*) into v_count from pg_catalog.jsonb_array_elements(p_snapshot->'input_assets') a
 join public.image_assets ia on ia.id::text=a->>'asset_id' and ia.owner_id=p_owner_id
 where ia.sha256=a->>'sha256' and
   ((a->>'role'='room_photo' and ia.role='room_photo' and ia.project_id=v_visit.project_id
     and ia.storage_key=v_config.snapshot->>'photo_key' and ia.status in ('verified','approved'))
    or (a->>'role'='product_reference' and ia.role='product_reference'
     and ia.product_id::text=a->>'product_id' and ia.status='approved'));
 if v_count<>pg_catalog.jsonb_array_length(p_snapshot->'input_assets') then
   return jsonb_build_object('status','invalid_asset');
 end if;
 v_month := pg_catalog.date_trunc('month',now())::date;
 v_count := null;
 insert into public.render_monthly_budgets(owner_id,month_start,used) values(p_owner_id,v_month,1)
 on conflict(owner_id,month_start) do update set used=public.render_monthly_budgets.used+1
 where public.render_monthly_budgets.used<30 returning used into v_count;
 if v_count is null then return jsonb_build_object('status','quota_exceeded'); end if;
 insert into public.render_jobs(owner_id,project_id,room_id,source_revision,input_fingerprint,
   idempotency_key,snapshot,status)
 values(p_owner_id,v_visit.project_id,p_room_id,p_source_revision,p_fingerprint,
   p_idempotency_key,p_snapshot,'queued') returning * into v_job;
 return jsonb_build_object('status','queued','job_id',v_job.id);
end $$;
revoke all on function public.enqueue_render_job(uuid,uuid,bigint,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.enqueue_render_job(uuid,uuid,bigint,uuid,text,jsonb) to service_role;

create function public.claim_render_job() returns jsonb language plpgsql security invoker set search_path = '' as $$
declare j public.render_jobs;
begin
 update public.render_jobs set status='failed',lease_token=null,lease_until=null,last_error='LEASE_EXPIRED'
 where status='processing' and lease_until<now() and attempts>=3;
 select * into j from public.render_jobs where
   (status='queued' and available_at<=now() or status='processing' and lease_until<now())
   and attempts<3 order by available_at,id for update skip locked limit 1;
 if not found then return null; end if;
 update public.render_jobs set status='processing',attempts=attempts+1,
   lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes'
 where id=j.id returning * into j;
 return jsonb_build_object('job_id',j.id,'owner_id',j.owner_id,'snapshot',j.snapshot,
   'lease_token',j.lease_token,'attempt',j.attempts);
end $$;
revoke all on function public.claim_render_job() from public,anon,authenticated;
grant execute on function public.claim_render_job() to service_role;

create function public.renew_render_lease(p_job_id uuid,p_lease_token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
 update public.render_jobs set lease_until=now()+interval '5 minutes'
 where id=p_job_id and status='processing' and lease_token=p_lease_token and lease_until>now();
 return found;
end $$;
revoke all on function public.renew_render_lease(uuid,uuid) from public,anon,authenticated;
grant execute on function public.renew_render_lease(uuid,uuid) to service_role;

create function public.finish_render_job(p_job_id uuid,p_lease_token uuid,p_result_asset_id uuid,p_error text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare j public.render_jobs;
begin
 select * into j from public.render_jobs where id=p_job_id for update;
 if not found or j.status<>'processing' or j.lease_token<>p_lease_token or j.lease_until<now()
 then return jsonb_build_object('status','stale_lease'); end if;
 if p_result_asset_id is not null then
   if not exists(select 1 from public.image_assets a where a.id=p_result_asset_id
      and a.owner_id=j.owner_id and a.project_id=j.project_id and a.role='render_output'
      and a.status in ('verified','approved')) then
     return jsonb_build_object('status','invalid_result');
   end if;
   update public.render_jobs set status='succeeded',result_asset_id=p_result_asset_id,
     lease_token=null,lease_until=null where id=j.id;
   return jsonb_build_object('status','succeeded');
 end if;
 update public.render_jobs set status=case when attempts>=3 then 'failed' else 'queued' end,
   available_at=now()+pg_catalog.make_interval(secs=>least(300,30*attempts*attempts)),
   last_error=left(coalesce(p_error,'PROVIDER_ERROR'),200),lease_token=null,lease_until=null
 where id=j.id;
 return jsonb_build_object('status',case when j.attempts>=3 then 'failed' else 'queued' end);
end $$;
revoke all on function public.finish_render_job(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_render_job(uuid,uuid,uuid,text) to service_role;

do $$ begin
 if pg_catalog.to_regclass('storage.buckets') is not null then
  execute 'insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values (''render-output'',''render-output'',false,12582912,array[''image/png''])
    on conflict (id) do update set public=false,file_size_limit=12582912,allowed_mime_types=array[''image/png'']';
 end if;
end $$;
