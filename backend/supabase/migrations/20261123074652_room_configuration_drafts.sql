-- Room configuration only. No catalog publication, prices or AI activation.
create table public.room_configuration_drafts (
 room_id uuid primary key references public.project_visits(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 revision bigint not null check(revision>0),
 source_revision bigint not null check(source_revision>0),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 updated_at timestamptz not null default now()
);
alter table public.room_configuration_drafts enable row level security;
revoke all on public.room_configuration_drafts from public,anon,authenticated;
grant select,insert,update on public.room_configuration_drafts to service_role;
grant select,update on public.projects,public.project_visits to service_role;
create index room_configuration_owner_idx on public.room_configuration_drafts(owner_id);
create function public.save_room_configuration_draft(p_owner_id uuid,p_room_id uuid,p_expected_revision bigint,p_source_revision bigint,p_snapshot jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_visit public.project_visits; v_config public.room_configuration_drafts;v_project public.projects;
begin
 if p_expected_revision is null or p_expected_revision<0 or p_source_revision is null or p_source_revision<1 or p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or octet_length(p_snapshot::text)>32768 then return jsonb_build_object('status','validation_error');end if;
 select * into v_visit from public.project_visits where id=p_room_id and owner_id=p_owner_id for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if v_visit.revision<>p_source_revision then return jsonb_build_object('status','source_revision_conflict');end if;
 select * into v_project from public.projects where id=v_visit.project_id and owner_id=p_owner_id for update;
 if (p_snapshot->>'project_revision') is distinct from v_project.revision::text then return jsonb_build_object('status','source_revision_conflict');end if;
 select * into v_config from public.room_configuration_drafts where room_id=p_room_id and owner_id=p_owner_id;
 if found then
  if v_config.snapshot=p_snapshot and v_config.source_revision=p_source_revision then return jsonb_build_object('status','replayed','record',to_jsonb(v_config));end if;
  if v_config.revision<>p_expected_revision then return jsonb_build_object('status','revision_conflict');end if;
  update public.room_configuration_drafts set revision=revision+1,snapshot=p_snapshot,source_revision=p_source_revision,updated_at=now() where room_id=p_room_id returning * into v_config;
 else
  if p_expected_revision<>0 then return jsonb_build_object('status','revision_conflict');end if;
  insert into public.room_configuration_drafts values(p_room_id,p_owner_id,1,p_source_revision,p_snapshot,now()) returning * into v_config;
 end if;
 return jsonb_build_object('status','saved','record',to_jsonb(v_config));
end $$;
revoke all on function public.save_room_configuration_draft(uuid,uuid,bigint,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.save_room_configuration_draft(uuid,uuid,bigint,bigint,jsonb) to service_role;
