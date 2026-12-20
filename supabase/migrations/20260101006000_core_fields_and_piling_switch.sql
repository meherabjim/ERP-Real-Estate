-- Engineer's core fields and the piling switch (2026-12-20, the owner's order).
--  * coreWallMm: the thickness of the concrete lift and stair walls, mm; empty keeps the planning rule (200 mm up to
--    33 m, then 250 / 300 / 350 mm by height) [VERIFY with the engineer].
--  * coreLiftWalls: concrete walls round the lifts, 'yes' (as before) or 'no'.
--  * coreStairWalls: concrete walls round the stairs, 'auto' (high-rise only, as before), 'yes' or 'no'.
--  * withPiling: "Include piling cost", 'auto' (as before), 'yes' or 'no'. Without a soil report 'no' leaves the
--    foundation out and the total is marked incomplete; with a report that needs piles it is locked on.
-- The defaults keep every estimate as it was. Saved estimates keep their values and open with the defaults.

update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'foundationContingencyPct');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select 'withPiling', sort + 1, 'choice', null, null, array['auto','yes','no'], false, '"auto"', null
  from public.estimator_inputs where key = 'foundationContingencyPct'
on conflict (key) do nothing;

update public.estimator_inputs set sort = sort + 3
  where sort > (select sort from public.estimator_inputs where key = 'slabBarAt');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value::jsonb, null
  from (select sort from public.estimator_inputs where key = 'slabBarAt') s,
    (values
      ('coreWallMm', 1, 'number', 150::numeric, 500::numeric, '{}'::text[], true, 'null'),
      ('coreLiftWalls', 2, 'choice', null, null, array['yes','no'], false, '"yes"'),
      ('coreStairWalls', 3, 'choice', null, null, array['auto','yes','no'], false, '"auto"')
    ) as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;
