-- Step 5 of the estimate plan: walls and finishes.
-- Outer walls get their own thickness (250 mm for a new estimate), right after the inner wall thickness.
-- Tiles are their own tick, off for a new estimate, and no longer under the finishes.

update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'wallThickness');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select 'outerWallThickness', sort + 1, 'number', 0.075, 0.4, '{}', false, '0.25', null
  from public.estimator_inputs where key = 'wallThickness'
on conflict (key) do nothing;

update public.estimator_inputs set default_value = 'false' where key = 'withTiles';

-- Saved estimates: the outer walls as thick as the walls they had, and tiles only where both the finishes and the
-- tiles were on, as before. (Tiled walls no longer get plaster too, and floors without tiles now get a plain cement
-- finish: those two are corrections, so such totals change.)
update public.estimates e set inputs = jsonb_build_object('outerWallThickness', coalesce(e.inputs->'wallThickness', '0.127'::jsonb)) || e.inputs;
update public.estimates e set inputs = e.inputs || jsonb_build_object('withTiles',
  coalesce(e.inputs->>'withFinishes', 'false') = 'true' and coalesce(e.inputs->>'withTiles', 'true') = 'true');
