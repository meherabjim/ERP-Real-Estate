-- The ground floor's use, and a switch for every piece of work priced on its own.
-- 1. What the ground floor is for: flats (as on the floors above, or another number of them), car parking (a guard
--    room and a toilet only, paid for by the flats), or one house. A flat's share of the cost follows its floor area.
-- 2. Switches, like the lift and electrical work, for excavation and sand filling, shuttering, roof waterproofing,
--    carting away dug soil, breaking the pile heads, pile integrity tests and fees. New estimates leave carting,
--    integrity tests and fees out until ticked.
-- Saved estimates keep their totals: their ground floor stays flats, and every switch stays on.

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('groundUse', 21, 'choice', null, null, array['flats','parking','house'], false, '"flats"', null),
  ('groundUnits', 22, 'integer', 1, 20, '{}', true, 'null', null),
  ('withPileHead', 178, 'yes_no', null, null, '{}', false, 'true', null),
  ('withIntegrity', 179, 'yes_no', null, null, '{}', false, 'false', null),
  ('withEarthwork', 795, 'yes_no', null, null, '{}', false, 'true', null),
  ('withShuttering', 796, 'yes_no', null, null, '{}', false, 'true', null),
  ('withRoof', 797, 'yes_no', null, null, '{}', false, 'true', null),
  ('withCarting', 798, 'yes_no', null, null, '{}', false, 'false', null),
  ('withFees', 799, 'yes_no', null, null, '{}', false, 'false', null)
on conflict (key) do nothing;

update public.estimates e set inputs =
  '{"groundUse":"flats","groundUnits":null,"withPileHead":true,"withIntegrity":true,"withEarthwork":true,"withShuttering":true,
    "withRoof":true,"withCarting":true,"withFees":true}'::jsonb
  || e.inputs;
