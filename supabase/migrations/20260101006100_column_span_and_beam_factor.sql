-- The column grid's longest span and the secondary-beam factor as engineer's fields (2026-12-20, the owner's order),
-- right after the core fields. Defaults keep every result as it was [VERIFY with the engineer]:
--  * maxColumnSpan: 5 m, the grid puts as many column lines as it takes to keep every span at or under it;
--  * secondaryBeamFactor: empty = the reference plan's 200 m of beams over its grid's 149.5 m (about 1.34).

update public.estimator_inputs set sort = sort + 2
  where sort > (select sort from public.estimator_inputs where key = 'coreStairWalls');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, 'number', v.min_value, v.max_value, '{}', v.optional, v.default_value::jsonb, null
  from (select sort from public.estimator_inputs where key = 'coreStairWalls') s,
    (values ('maxColumnSpan', 1, 3::numeric, 10::numeric, false, '5'),
            ('secondaryBeamFactor', 2, 1::numeric, 2::numeric, true, 'null')) as v(key, n, min_value, max_value, optional, default_value)
on conflict (key) do nothing;
