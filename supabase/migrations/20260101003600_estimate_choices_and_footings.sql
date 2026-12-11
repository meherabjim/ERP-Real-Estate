-- The estimate can show only what the user wants, and small buildings can be estimated without a soil report.
-- 1. Switches: lift and generator (automatic, yes or no), and on/off for electrical work, water and sanitary work,
--    finishes (paint, doors, windows and tiles) and the boundary wall.
-- 2. Without a soil report, a building of up to 5 floors gets footings sized on an assumed bearing capacity
--    (100 kN/m², about 1 ton a sq ft, for firm ground). The load of one part is worked out by the app.
-- Saved estimates get the defaults, which keep everything in as before.

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('withLift', 71, 'choice', null, null, array['auto','yes','no'], false, '"auto"', null),
  ('withGenerator', 72, 'choice', null, null, array['auto','yes','no'], false, '"auto"', null),
  ('withElectrical', 73, 'yes_no', null, null, '{}', false, 'true', null),
  ('withWater', 74, 'yes_no', null, null, '{}', false, 'true', null),
  ('withFinishes', 75, 'yes_no', null, null, '{}', false, 'true', null),
  ('withBoundary', 76, 'yes_no', null, null, '{}', false, 'true', null),
  ('soilBearing', 135, 'number', 50, 300, '{}', false, '100', null),        -- kN/m², assumed
  ('footingLoad', 136, 'number', 1, 100000, '{}', true, 'null', null)      -- kN, worked out by the app
on conflict (key) do nothing;

update public.estimates e set inputs =
  (select jsonb_object_agg(i.key, i.default_value) from public.estimator_inputs i
   where i.key in ('withLift','withGenerator','withElectrical','withWater','withFinishes','withBoundary','soilBearing','footingLoad'))
  || e.inputs;
