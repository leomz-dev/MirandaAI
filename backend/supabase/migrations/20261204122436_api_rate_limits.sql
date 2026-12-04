-- Fixed windows are enforced atomically in PostgreSQL across all web instances.
create table public.api_rate_windows (
 owner_id uuid not null references auth.users(id) on delete cascade,
 bucket text not null check(length(bucket) between 1 and 80),
 window_start timestamptz not null,
 used integer not null check(used > 0),
 primary key(owner_id,bucket,window_start)
);
create index api_rate_windows_expiry_idx on public.api_rate_windows(window_start);
alter table public.api_rate_windows enable row level security;
revoke all on public.api_rate_windows from public,anon,authenticated;
grant select,insert,update,delete on public.api_rate_windows to service_role;

create function public.take_api_budget(p_owner_id uuid,p_bucket text,p_limit integer,p_window_seconds integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_start timestamptz; v_used integer; v_retry integer;
begin
 if p_owner_id is null or p_bucket is null or length(p_bucket) not between 1 and 80
    or p_limit not between 1 and 1000 or p_window_seconds not between 1 and 3600 then
   return jsonb_build_object('status','invalid');
 end if;
 v_start := pg_catalog.to_timestamp(
   pg_catalog.floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
 insert into public.api_rate_windows(owner_id,bucket,window_start,used)
 values(p_owner_id,p_bucket,v_start,1)
 on conflict(owner_id,bucket,window_start) do update
   set used=public.api_rate_windows.used+1
   where public.api_rate_windows.used < p_limit
 returning used into v_used;
 v_retry := greatest(1,p_window_seconds -
   (extract(epoch from now())::integer % p_window_seconds));
 if v_used is null then return jsonb_build_object('status','limited','retry_after',v_retry); end if;
 return jsonb_build_object('status','ok','remaining',p_limit-v_used);
end $$;
revoke all on function public.take_api_budget(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.take_api_budget(uuid,text,integer,integer) to service_role;
