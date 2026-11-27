-- Invented demo transport rates. Replace with approved commercial values before real use.
-- Two non-overlapping windows per city: 2026-01-01→2028-01-01 and 2028-01-01→2030-01-01.
insert into public.transport_rates(city,currency,amount_minor,minor_unit_scale,valid_from,valid_until,status)
select v.city,'COP',(round(v.amount * w.factor / 100) * 100)::bigint,0,w.valid_from,w.valid_until,'published'
from (values ('Bogotá',180000::numeric),('Medellín',220000::numeric),('Cali',280000::numeric)) as v(city,amount)
cross join (values
  (date '2026-01-01',date '2028-01-01',1.00::numeric),
  (date '2028-01-01',date '2030-01-01',1.12::numeric)
) as w(valid_from,valid_until,factor)
where not exists (
  select 1 from public.transport_rates x
  where x.city = v.city and x.currency = 'COP' and x.valid_from = w.valid_from
);
