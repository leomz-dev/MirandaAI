-- Las tarifas de los productos de demostración y de transporte cargadas hasta hoy también son inventadas
-- (ver seed_catalog_prices, seed_transport_rates y seed_barranquilla_rates). Se marcan como prueba para que
-- la cotización avise. El valor inicial marca las filas existentes sin reescribir tarifas publicadas,
-- que son inmutables; las que se publiquen desde ahora nacen como reales.
alter table public.price_versions add column is_test boolean not null default true;
alter table public.price_versions alter column is_test set default false;
alter table public.transport_rates add column is_test boolean not null default true;
alter table public.transport_rates alter column is_test set default false;
