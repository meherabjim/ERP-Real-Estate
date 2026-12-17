-- 2026-12-17: the 10% added to the building's own weight for the foundation load is gone (stairs, lift walls and the
-- parapet are already counted); the roof water tank is added instead. Empty means 10 kN a home (design.ts TANK).

update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'buildingLoad');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select 'waterTankLoad', sort + 1, 'number', 0, 100000, '{}', true, 'null', null
  from public.estimator_inputs where key = 'buildingLoad'
on conflict (key) do nothing;
