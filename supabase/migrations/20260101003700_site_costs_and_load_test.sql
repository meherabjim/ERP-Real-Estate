-- Costs a real site has that the estimate left out, and a planned pile load test.
-- 1. A planned pile load test: the design then uses the full pile value instead of half, and the test is priced.
-- 2. New priced work: breaking pile heads, pile integrity tests, pile load tests, carting away dug soil, an electric
--    substation and a fire fighting system (automatic from 6 floors), and RAJUK, design and other fees as one amount.
-- 3. Tasks overlap 35% by default in new estimates, as on a real site where lower floors are finished while upper
--    floors are built.
-- 4. Smaller columns higher up: every 3 floors the columns are sized for the floors above them only.
-- Saved estimates keep their totals: they get the new rates as 0, no load test and one column size, and their overlap stays as it was.

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('withSubstation', 77, 'choice', null, null, array['auto','yes','no'], false, '"auto"', null),
  ('withFire', 78, 'choice', null, null, array['auto','yes','no'], false, '"auto"', null),
  ('columnTaper', 245, 'yes_no', null, null, '{}', false, 'true', null),
  ('pileLoadTest', 175, 'yes_no', null, null, '{}', false, 'false', null),
  ('ratePileHead', 870, 'number', 0, 1000000, '{}', false, '1500', null),                -- ৳ a pile
  ('rateIntegrity', 875, 'number', 0, 1000000, '{}', false, '1000', null),               -- ৳ a pile
  ('rateLoadTest', 880, 'number', 0, 10000000, '{}', false, '250000', null),             -- ৳ a test
  ('rateCarting', 885, 'number', 0, 100000, '{}', false, '600', null),                   -- ৳/m³
  ('rateSubstation', 890, 'number', 0, 100000000, '{}', false, '3000000', null),         -- ৳ each
  ('rateFire', 895, 'number', 0, 100000, '{}', false, '100', null),                      -- ৳/sq ft
  ('feesAmount', 900, 'number', 0, 1000000000, '{}', false, '0', null)                   -- ৳ in all
on conflict (key) do nothing;

update public.estimator_inputs set default_value = '35' where key = 'overlapPct';

update public.estimates e set inputs =
  '{"withSubstation":"auto","withFire":"auto","pileLoadTest":false,"columnTaper":false,"ratePileHead":0,"rateIntegrity":0,"rateLoadTest":0,
    "rateCarting":0,"rateSubstation":0,"rateFire":0,"feesAmount":0}'::jsonb
  || e.inputs;
