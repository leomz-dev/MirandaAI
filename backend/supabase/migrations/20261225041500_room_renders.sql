-- Render con IA: la foto del ambiente con los productos y acabados elegidos.
-- Cada fila es un intento y a la vez el registro del gasto, por eso sobrevive al
-- borrado del ambiente o de la persona. Independiente de render_jobs.
create table public.room_renders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete set null,
  room_id uuid references public.project_visits(id) on delete set null,
  idempotency_key uuid not null,
  request jsonb not null check (jsonb_typeof(request) = 'object' and octet_length(request::text) <= 32768),
  status text not null default 'processing' check (status in ('processing','succeeded','failed')),
  storage_key text,
  error_code text check (length(error_code) <= 60),
  usage jsonb,
  -- Millonésimas de dólar. Mientras se genera cuenta la reserva; al terminar, el costo.
  reserved_micros bigint not null check (reserved_micros > 0),
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (owner_id, idempotency_key),
  check ((status = 'succeeded') = (storage_key is not null)),
  check ((status = 'processing') = (finished_at is null))
);
create unique index room_renders_one_processing on public.room_renders (room_id) where status = 'processing';
create index room_renders_room_idx on public.room_renders (room_id, created_at desc);

alter table public.room_renders enable row level security;
revoke all on public.room_renders from public, anon, authenticated;
grant select, insert, update on public.room_renders to service_role;
grant select on public.catalog_products, public.project_visits, public.room_configuration_drafts to service_role;

create function public.room_render_spend()
returns bigint language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(case status when 'processing' then reserved_micros else cost_micros end), 0)::bigint
  from public.room_renders;
$$;

-- Aparta presupuesto antes de llamar al proveedor. El candado global impide que dos
-- solicitudes simultáneas superen juntas el tope.
create function public.reserve_room_render(
  p_owner_id uuid, p_room_id uuid, p_idempotency_key uuid, p_configuration_revision bigint,
  p_request jsonb, p_reserved_micros bigint, p_budget_micros bigint)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_render public.room_renders;
begin
  if p_owner_id is null or p_room_id is null or p_idempotency_key is null or p_configuration_revision is null
     or p_request is null or jsonb_typeof(p_request) <> 'object' or octet_length(p_request::text) > 32768
     or coalesce(p_reserved_micros, 0) <= 0 or p_budget_micros is null then
    return jsonb_build_object('status', 'validation_error');
  end if;
  perform pg_advisory_xact_lock(1907622);
  -- El servidor corta a los 5 minutos: lo que siga abierto después se perdió y pudo cobrarse.
  update public.room_renders set status = 'failed', error_code = 'RENDER_TIMEOUT',
    cost_micros = reserved_micros, finished_at = now()
    where status = 'processing' and created_at < now() - interval '6 minutes';

  select * into v_render from public.room_renders
    where owner_id = p_owner_id and idempotency_key = p_idempotency_key;
  if found then
    if v_render.room_id is distinct from p_room_id or v_render.request <> p_request then
      return jsonb_build_object('status', 'idempotency_conflict');
    end if;
    return jsonb_build_object('status', 'replayed', 'id', v_render.id);
  end if;
  if not exists (select 1 from public.project_visits where id = p_room_id and owner_id = p_owner_id) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.room_configuration_drafts
      where room_id = p_room_id and owner_id = p_owner_id and revision = p_configuration_revision) then
    return jsonb_build_object('status', 'revision_conflict');
  end if;
  if exists (select 1 from public.room_renders where room_id = p_room_id and status = 'processing') then
    return jsonb_build_object('status', 'busy');
  end if;
  if public.room_render_spend() + p_reserved_micros > p_budget_micros then
    return jsonb_build_object('status', 'budget_exhausted');
  end if;
  insert into public.room_renders (owner_id, room_id, idempotency_key, request, reserved_micros)
    values (p_owner_id, p_room_id, p_idempotency_key, p_request, p_reserved_micros)
    returning * into v_render;
  return jsonb_build_object('status', 'reserved', 'id', v_render.id);
end $$;

create function public.finish_room_render(
  p_id uuid, p_storage_key text, p_error_code text, p_usage jsonb, p_cost_micros bigint)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if (p_storage_key is null) = (p_error_code is null) or p_cost_micros is null or p_cost_micros < 0 then
    return jsonb_build_object('status', 'validation_error');
  end if;
  update public.room_renders set
    status = case when p_storage_key is null then 'failed' else 'succeeded' end,
    storage_key = p_storage_key, error_code = p_error_code, usage = p_usage,
    cost_micros = p_cost_micros, finished_at = now()
    where id = p_id and status = 'processing';
  if not found then return jsonb_build_object('status', 'not_processing'); end if;
  return jsonb_build_object('status', 'finished');
end $$;

revoke all on function public.room_render_spend() from public, anon, authenticated;
revoke all on function public.reserve_room_render(uuid,uuid,uuid,bigint,jsonb,bigint,bigint) from public, anon, authenticated;
revoke all on function public.finish_room_render(uuid,text,text,jsonb,bigint) from public, anon, authenticated;
grant execute on function public.room_render_spend() to service_role;
grant execute on function public.reserve_room_render(uuid,uuid,uuid,bigint,jsonb,bigint,bigint) to service_role;
grant execute on function public.finish_room_render(uuid,text,text,jsonb,bigint) to service_role;

do $$ begin
  if pg_catalog.to_regclass('storage.buckets') is not null then
    execute 'insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values (''room-renders'',''room-renders'',false,12582912,array[''image/jpeg''])
      on conflict (id) do update set public = false';
  end if;
end $$;
