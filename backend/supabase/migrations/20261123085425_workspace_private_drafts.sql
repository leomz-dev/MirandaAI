-- Private cloud backups only: never publishes catalogue products or prices.
create table public.workspace_private_drafts (
 owner_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('catalog_product','image_plan')),
 draft_key text not null check(length(draft_key) between 1 and 100),
 revision bigint not null check(revision>0),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=32768),
 updated_at timestamptz not null default now(),
 primary key(owner_id,kind,draft_key)
);
alter table public.workspace_private_drafts enable row level security;
revoke all on public.workspace_private_drafts from public,anon,authenticated;
grant select,insert,update on public.workspace_private_drafts to service_role;
create function public.save_workspace_private_draft(p_owner_id uuid,p_kind text,p_draft_key text,p_expected_revision bigint,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.workspace_private_drafts;
begin
 if p_kind not in ('catalog_product','image_plan') or p_kind is null or p_expected_revision is null or p_expected_revision<0 or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>32768 or p_draft_key is null or length(p_draft_key)>100 then return jsonb_build_object('status','validation_error');end if;
 if p_kind='image_plan' and not exists(select 1 from public.project_visits where id::text=p_draft_key and owner_id=p_owner_id) then return jsonb_build_object('status','not_found');end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text||':'||p_kind||':'||p_draft_key,0));
 select * into r from public.workspace_private_drafts where owner_id=p_owner_id and kind=p_kind and draft_key=p_draft_key;
 if found then
  if r.payload=p_payload then return jsonb_build_object('status','replayed','record',to_jsonb(r));end if;
  if r.revision<>p_expected_revision then return jsonb_build_object('status','revision_conflict');end if;
  update public.workspace_private_drafts set payload=p_payload,revision=revision+1,updated_at=now() where owner_id=p_owner_id and kind=p_kind and draft_key=p_draft_key returning * into r;
 else
  if p_expected_revision<>0 then return jsonb_build_object('status','revision_conflict');end if;
  insert into public.workspace_private_drafts values(p_owner_id,p_kind,p_draft_key,1,p_payload,now()) returning * into r;
 end if;
 return jsonb_build_object('status','saved','record',to_jsonb(r));
end $$;
revoke all on function public.save_workspace_private_draft(uuid,text,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.save_workspace_private_draft(uuid,text,text,bigint,jsonb) to service_role;
