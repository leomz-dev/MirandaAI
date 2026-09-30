-- Minimal authenticated draft persistence for the current projects/visits flow.
-- Prices, catalog selections, photo uploads, calculations, and quotations are out of scope.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  client text not null check (length(btrim(client)) > 0),
  city text,
  base_date date not null,
  revision bigint not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_id_owner_key unique (id, owner_id)
);

create table public.project_visits (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  space text,
  width text,
  length text,
  wall_height text,
  plumbing text,
  floor text,
  lighting text,
  photo_name text,
  revision bigint not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_visits_project_owner_fkey
    foreign key (project_id, owner_id)
    references public.projects (id, owner_id)
    on delete cascade
);

create index project_visits_project_id_idx on public.project_visits (project_id);
create index projects_owner_updated_idx on public.projects (owner_id, updated_at desc);

alter table public.projects enable row level security;
alter table public.project_visits enable row level security;

revoke all on table public.projects from public, anon, authenticated;
revoke all on table public.project_visits from public, anon, authenticated;

grant select on table public.projects, public.project_visits to authenticated;
grant insert (id, name, client, city, base_date) on public.projects to authenticated;
grant update (name, client, city, base_date) on public.projects to authenticated;
grant insert (
  id, project_id, name, space, width, length, wall_height, plumbing, floor, lighting, photo_name
) on public.project_visits to authenticated;
grant update (
  name, space, width, length, wall_height, plumbing, floor, lighting, photo_name
) on public.project_visits to authenticated;

create policy projects_select_own
  on public.projects for select to authenticated
  using (owner_id = (select auth.uid()));

create policy projects_insert_own
  on public.projects for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy projects_update_own
  on public.projects for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy project_visits_select_own
  on public.project_visits for select to authenticated
  using (owner_id = (select auth.uid()));

create policy project_visits_insert_own
  on public.project_visits for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy project_visits_update_own
  on public.project_visits for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create schema if not exists miranda_private;
revoke all on schema miranda_private from public, anon, authenticated;

create or replace function miranda_private.bump_draft_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new) - array['revision', 'updated_at'])
      is distinct from (to_jsonb(old) - array['revision', 'updated_at']) then
    new.revision := old.revision + 1;
    new.updated_at := now();
  else
    new.revision := old.revision;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

revoke all on function miranda_private.bump_draft_revision() from public, anon, authenticated;

create trigger projects_bump_draft_revision
  before update on public.projects
  for each row execute function miranda_private.bump_draft_revision();

create trigger project_visits_bump_draft_revision
  before update on public.project_visits
  for each row execute function miranda_private.bump_draft_revision();
