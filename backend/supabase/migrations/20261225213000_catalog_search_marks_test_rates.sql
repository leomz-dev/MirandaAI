-- La búsqueda del catálogo publicado indica qué tarifas son de prueba. Solo se añade ese dato a cada precio;
-- los permisos y el resto de las funciones no cambian. Si una base no tiene todavía la búsqueda por
-- ambientes (20261209090000), se actualiza la que exista.
do $$
declare fn regprocedure; body text; marked text;
begin
  foreach fn in array array_remove(array[
    to_regprocedure('public.search_published_catalog(text,text,text,text,text,integer,integer)'),
    to_regprocedure('public.search_scoped_catalog(text,text[],text[],text,text,text,integer,integer)')
  ], null) loop
    body := pg_get_functiondef(fn);
    marked := replace(body, '''valid_until'', pv.valid_until::text', '''valid_until'', pv.valid_until::text, ''is_test'', pv.is_test');
    if marked = body then raise exception 'unexpected definition: %', fn; end if;
    execute marked;
  end loop;
end $$;
