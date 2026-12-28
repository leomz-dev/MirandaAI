-- Vistas del plano en obra gris. Datos ficticios; usa el metraje creado en plan-zones.sql.
set role service_role;
insert into public.builder_plan_views(id,unit_id,zone_label,plan_path,storage_key,shows) values
  ('1a000000-0000-4000-8000-000000000101','18000000-0000-4000-8000-000000000101','Sala','1b000000-0000-4000-8000-000000000101.webp',
   '18000000-0000-4000-8000-000000000101/1a000000-0000-4000-8000-000000000101.jpg','{ventana}');
do $$ begin
  begin
    insert into public.builder_plan_views(unit_id,zone_label,plan_path,storage_key) values
      ('18000000-0000-4000-8000-000000000101',' sala','1b000000-0000-4000-8000-000000000101.webp','18000000-0000-4000-8000-000000000101/1a000000-0000-4000-8000-000000000102.jpg');
    raise exception 'repeated view position';
  exception when unique_violation then null; end;
  begin
    insert into public.builder_plan_views(unit_id,zone_label,plan_path,storage_key,shows) values
      ('18000000-0000-4000-8000-000000000101','Cocina','1b000000-0000-4000-8000-000000000101.webp','18000000-0000-4000-8000-000000000101/1a000000-0000-4000-8000-000000000103.jpg','{piscina}');
    raise exception 'unknown element accepted';
  exception when check_violation then null; end;
  begin
    insert into public.builder_plan_views(unit_id,zone_label,plan_path,storage_key) values
      ('18000000-0000-4000-8000-000000000101','Cocina','1b000000-0000-4000-8000-000000000101.webp','../room-renders/x.jpg');
    raise exception 'storage key outside its folder';
  exception when check_violation then null; end;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$ begin
  if (select count(*) from public.builder_plan_views) <> 1 then raise exception 'team cannot read views'; end if;
  begin
    delete from public.builder_plan_views;
    raise exception 'team deleted views';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = '77000000-0000-4000-8000-000000000099';
do $$ begin
  if (select count(*) from public.builder_plan_views) <> 0 then raise exception 'views visible without a role'; end if;
end $$;
reset role;
set role anon;
do $$ begin
  perform 1 from public.builder_plan_views;
  raise exception 'anonymous view read allowed';
exception when insufficient_privilege then null; end $$;
reset role;
select 'PASS: plan views limits, team read and server-only writes' as result;
