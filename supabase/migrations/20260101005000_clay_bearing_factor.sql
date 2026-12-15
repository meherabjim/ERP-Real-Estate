-- The factor for the bearing capacity of clay and silt under footings, from the soil report's SPT N
-- (design.ts shallowSoil): an engineer's setting, 6 × N kN/m² unless changed. Right after the footing load.
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('clayBearingFactor', 137, 'number', 3, 12, '{}', false, '6', null)
on conflict (key) do nothing;

update public.estimates e set inputs = '{"clayBearingFactor":6}'::jsonb || e.inputs;
