-- PDF status is stored separately so issued quotation snapshots remain append-only.
create table public.quotation_documents (
 quotation_id uuid primary key references public.quotations(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','archived')),
 storage_key text unique,
 archived_at timestamptz,
 check ((status = 'pending' and storage_key is null and archived_at is null)
     or (status = 'archived' and storage_key is not null and archived_at is not null))
);
alter table public.quotation_documents enable row level security;
revoke all on public.quotation_documents from public, anon, authenticated;
grant select, insert, update on public.quotation_documents to service_role;
create function miranda_private.create_quotation_document() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 insert into public.quotation_documents(quotation_id,owner_id) values(new.id,new.owner_id);
 return new;
end $$;
revoke all on function miranda_private.create_quotation_document() from public, anon, authenticated;
create trigger quotations_create_document after insert on public.quotations
for each row execute function miranda_private.create_quotation_document();
insert into public.quotation_documents(quotation_id,owner_id)
select id,owner_id from public.quotations on conflict (quotation_id) do nothing;

create function public.archive_quotation_pdf(p_owner_id uuid,p_quotation_id uuid,p_storage_key text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare d public.quotation_documents;
begin
 if p_storage_key is distinct from (p_owner_id::text || '/' || p_quotation_id::text || '.pdf')
 then return jsonb_build_object('status','invalid_key'); end if;
 select * into d from public.quotation_documents
 where quotation_id=p_quotation_id and owner_id=p_owner_id for update;
 if not found then return jsonb_build_object('status','not_found'); end if;
 if d.status='archived' then return jsonb_build_object('status','archived','storage_key',d.storage_key); end if;
 update public.quotation_documents set status='archived', storage_key=p_storage_key, archived_at=now()
 where quotation_id=p_quotation_id;
 return jsonb_build_object('status','archived','storage_key',p_storage_key);
end $$;
revoke all on function public.archive_quotation_pdf(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.archive_quotation_pdf(uuid,uuid,text) to service_role;

-- Storage is supplied by Supabase in hosted projects; local SQL contract tests
-- intentionally run without it. The bucket is always private and PDF-only.
do $$ begin
 if pg_catalog.to_regclass('storage.buckets') is not null then
  execute 'insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values (''quotation-pdfs'',''quotation-pdfs'',false,1048576,array[''application/pdf''])
    on conflict (id) do update set public=false,file_size_limit=1048576,allowed_mime_types=array[''application/pdf'']';
 end if;
end $$;
