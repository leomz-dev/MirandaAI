-- Contract test for SQL-side canonical catalog search, faceting, and pagination.
begin;
insert into public.catalog_products(id, sku, name, category, material, finish, dimensions, unit, status) values
  ('91000000-0000-4000-8000-000000000001', 'CAT-A', 'Porcelanato Arena', 'Pisos', 'Porcelanato', 'Mate', '60x120', 'm2', 'published'),
  ('91000000-0000-4000-8000-000000000002', 'CAT-B', 'Grifería Negra', 'Grifería', 'Acero', 'Negro Mate', 'Standard', 'unit', 'published'),
  ('91000000-0000-4000-8000-000000000003', 'CAT-DRAFT', 'Producto Borrador', 'Pisos', 'Cerámica', 'Brillante', '30x30', 'm2', 'draft');

do $$ begin
  if has_function_privilege('anon', 'public.search_published_catalog(text,text,text,text,text,integer,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.search_published_catalog(text,text,text,text,text,integer,integer)', 'EXECUTE') then
    raise exception 'search_published_catalog exposed to end users';
  end if;
end $$;

insert into public.catalog_products (sku,name,category,status,applicable_spaces) values
  ('SCOPE-1','Scoped shared','Piso y Pared','published',array['Baños y Labores']),
  ('SCOPE-2','Scoped single','Piso','published',array['Baño Principal']),
  ('SCOPE-3','Scoped universal','Piso','published',array['Todos']),
  ('SCOPE-4','Scoped kitchen','Piso','published',array['Cocina']);
set local role service_role;
do $$
declare res jsonb;
begin
  res := public.search_published_catalog('Arena', '', '', '', 'name', 0, 25);
  if (res->>'total')::int <> 1 then raise exception 'expected 1 match for Arena, got %', res; end if;
  if res->'items'->0->>'sku' <> 'CAT-A' then raise exception 'unexpected SKU: %', res; end if;
  if not (res->'facets'->'category' ? 'Pisos') or not (res->'facets'->'material' ? 'Porcelanato') then
    raise exception 'missing facets: %', res->'facets';
  end if;
  res := public.search_scoped_catalog('Scoped',array['Piso','Piso y Pared'],array['Todos','Baño Principal','Baños y Labores'],'','','sku',0,2);
  if (res->>'total')::int <> 3 or (res->>'next_offset')::int <> 2 then raise exception 'room and shared category pagination: %', res; end if;
  res := public.search_scoped_catalog('Scoped',array['Pared','Piso y Pared'],array['Todos','Baños y Labores','Zona de Labores'],'','','sku',0,25);
  if (res->>'total')::int <> 1 or res->'items'->0->>'sku' <> 'SCOPE-1' then raise exception 'shared wall missing: %', res; end if;
  -- Las tarifas inventadas llegan marcadas a la pantalla en las dos búsquedas.
  res := public.search_published_catalog('PIS-001', '', '', '', 'name', 0, 25);
  if not (res->'items'->0->'prices'->0->>'is_test')::boolean then raise exception 'test rate not marked: %', res; end if;
  res := public.search_scoped_catalog('PIS-001','{}','{}','','','name',0,25);
  if not (res->'items'->0->'prices'->0->>'is_test')::boolean then raise exception 'scoped test rate not marked: %', res; end if;
  -- Draft products must never appear in results or facets.
  res := public.search_published_catalog('Borrador', '', '', '', 'name', 0, 25);
  if (res->>'total')::int <> 0 then raise exception 'draft leaked into published catalog search'; end if;
end $$;
reset role;
rollback;
\echo 'PASS: SQL canonical catalog search, facets, and grants'
