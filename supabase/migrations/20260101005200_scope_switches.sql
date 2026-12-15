-- Step 4 of the estimate plan: scope switches.
-- A missing switch now means off (works.ts isOn), stairs have their own choice, sand filling is its own tick,
-- and a new estimate is the structure only: substation, fire system and roof waterproofing are not added on their own.

-- Sand filling under the ground floor, right after excavation (withEarthwork).
update public.estimator_inputs set sort = sort + 1 where sort >= 798;
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('withFilling', 798, 'yes_no', null, null, '{}', false, 'false', null)
on conflict (key) do nothing;

-- Stairs between floors (auto from 2 floors) and the stair to the roof, right after the number of stairs.
update public.estimator_inputs set sort = sort + 2 where sort >= 264;
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('withStair', 264, 'choice', null, null, array['auto','yes','no'], false, '"auto"', null),
  ('withRoofStair', 265, 'yes_no', null, null, '{}', false, 'false', null)
on conflict (key) do nothing;

-- Structure only by default.
update public.estimator_inputs set default_value = '"no"' where key in ('withSubstation', 'withFire');
update public.estimator_inputs set default_value = 'false' where key = 'withRoof';

-- Saved estimates keep their totals: every switch that used to be on when missing is written in as on,
-- filling follows the old excavation-and-filling switch, the old stair count stays (one flight a floor),
-- and substation, fire and lift keep the old automatic rule when they had no choice saved.
update public.estimates e set inputs = '{"withBoundary":true,"withCarting":true,"withDoors":true,"withEarthwork":true,"withElectrical":true,"withFees":true,"withFinishes":true,"withIntegrity":true,"withPaint":true,"withPileHead":true,"withRoof":true,"withShuttering":true,"withTiles":true,"withWater":true,"withSubstation":"auto","withFire":"auto","withLift":"auto"}'::jsonb || e.inputs;
update public.estimates e set inputs = jsonb_build_object('withFilling', coalesce(e.inputs->'withEarthwork', 'true'::jsonb)) || e.inputs;
update public.estimates e set inputs = '{"withStair":"yes","withRoofStair":true}'::jsonb || e.inputs;
