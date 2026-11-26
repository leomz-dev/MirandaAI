-- Invented demo publication of the canonical catalog and its tariffs.
-- Replace every row with approved commercial data before real use. Each product/city
-- carries two non-overlapping validity windows: 2026-01-01→2028-01-01 (2026–2027)
-- and 2028-01-01→2030-01-01 (2028–2029). Amounts are integer Colombian pesos.
insert into public.catalog_products (sku,name,category,description,status) values
  ('PIS-001','Piso laminado roble claro','Pisos','Laminado AC4 de 8 mm para uso residencial.','published'),
  ('PIS-002','Piso vinílico gris cemento','Pisos','Vinílico en rollo, tránsito alto.','published'),
  ('MUR-001','Pintura vinílica blanca mate','Muros','Pintura interior lavable, dos manos.','published'),
  ('BAN-001','Sanitario dos piezas blanco','Baños','Sanitario de tanque, consumo eficiente.','published'),
  ('BAN-002','Lavamanos con pedestal blanco','Baños','Lavamanos cerámico con pedestal.','published'),
  ('GRF-001','Grifería monocomando cromada','Grifería','Monocomando para lavamanos.','published'),
  ('COC-001','Mesón de cuarzo gris','Cocinas','Cuarzo gris pulido, canto recto.','published'),
  ('ILL-001','Panel LED empotrado 18 W','Iluminación','Panel redondo 18 W, luz neutra.','published')
on conflict (sku) do nothing;

insert into public.price_versions (product_id,city,currency,unit_amount_minor,minor_unit_scale,unit,valid_from,valid_until,status)
select p.id, c.city, 'COP',
       (round(v.amount * c.factor * w.factor / 100) * 100)::bigint,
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
cross join (values ('Bogotá',1.00::numeric),('Medellín',0.97::numeric),('Cali',0.95::numeric)) as c(city,factor)
cross join (values
  (date '2026-01-01',date '2028-01-01',1.00::numeric),
  (date '2028-01-01',date '2030-01-01',1.12::numeric)
) as w(valid_from,valid_until,factor)
where not exists (
  select 1 from public.price_versions x
  where x.product_id = p.id and x.city = c.city and x.currency = 'COP' and x.valid_from = w.valid_from
);
