-- Invented demo rates for Barranquilla (the operating city). Replace with approved
-- commercial values before real use. Same two windows as the rest of the seed:
-- 2026-01-01→2028-01-01 (2026–2027) and 2028-01-01→2030-01-01 (2028–2029).
insert into public.transport_rates(city,currency,amount_minor,minor_unit_scale,valid_from,valid_until,status)
select 'Barranquilla','COP',(round(200000 * w.factor / 100) * 100)::bigint,0,w.valid_from,w.valid_until,'published'
from (values
  (date '2026-01-01',date '2028-01-01',1.00::numeric),
  (date '2028-01-01',date '2030-01-01',1.12::numeric)
) as w(valid_from,valid_until,factor)
where not exists (
  select 1 from public.transport_rates x
  where x.city = 'Barranquilla' and x.currency = 'COP' and x.valid_from = w.valid_from
);

insert into public.price_versions (product_id,city,currency,unit_amount_minor,minor_unit_scale,unit,valid_from,valid_until,status)
select p.id, 'Barranquilla', 'COP',
       (round(v.amount * 1.02 * w.factor / 100) * 100)::bigint,
       0, v.unit, w.valid_from, w.valid_until, 'published'
from (values
  ('PIS-001',129900::numeric,'m2'),
  ('PIS-002',109900::numeric,'m2'),
  ('MUR-001', 42500::numeric,'m2'),
  ('BAN-001',689000::numeric,'unit'),
  ('BAN-002',519000::numeric,'unit'),
  ('GRF-001',349000::numeric,'unit'),
  ('COC-001',1290000::numeric,'m2'),
  ('ILL-001', 79900::numeric,'unit')
) as v(sku,amount,unit)
join public.catalog_products p on p.sku = v.sku
cross join (values
  (date '2026-01-01',date '2028-01-01',1.00::numeric),
  (date '2028-01-01',date '2030-01-01',1.12::numeric)
) as w(valid_from,valid_until,factor)
where not exists (
  select 1 from public.price_versions x
  where x.product_id = p.id and x.city = 'Barranquilla' and x.currency = 'COP' and x.valid_from = w.valid_from
);
