-- New estimates start with only the building itself, and piles can be estimated without a soil report when asked.
-- 1. Electrical work, water and sanitary work, finishes and the boundary wall are left out of a new estimate until the
--    user ticks them. Saved estimates keep the values they were saved with.
-- 2. Without a soil report there are no piles. A user who wants a rough pile estimate anyway ticks "piles without a soil
--    test": the piles are then sized on an assumed side friction (15 kN/m² by default, for soft ground) along the pile,
--    with nothing taken for the tip. Saved estimates get the tick off, so their totals do not change.

update public.estimator_inputs set default_value = 'false'
 where key in ('withElectrical', 'withWater', 'withFinishes', 'withBoundary');

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('pileWithoutTest', 176, 'yes_no', null, null, '{}', false, 'false', null),
  ('pileFriction', 177, 'number', 5, 60, '{}', false, '15', null)              -- kN/m², assumed
on conflict (key) do nothing;

update public.estimates e set inputs = '{"pileWithoutTest":false,"pileFriction":15}'::jsonb || e.inputs;
