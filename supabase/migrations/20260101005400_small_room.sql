-- Step 6 of the estimate plan: a small room.
-- "What is built" (flats or a house, or one room) and "Structure" (automatic, a column and beam frame, or load-bearing
-- brick walls on a stepped brick footing), right before "What the ground floor is for".

update public.estimator_inputs set sort = sort + 2
  where sort >= (select sort from public.estimator_inputs where key = 'groundUse');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select 'buildingType', sort - 2, 'choice', null, null, array['flats','room'], false, '"flats"', null
  from public.estimator_inputs where key = 'groundUse'
on conflict (key) do nothing;
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select 'structure', sort - 1, 'choice', null, null, array['auto','frame','loadBearing'], false, '"auto"', null
  from public.estimator_inputs where key = 'groundUse'
on conflict (key) do nothing;

-- Saved estimates keep their frame (a small one on "auto" would otherwise turn load-bearing and change its total).
update public.estimates e set inputs = '{"buildingType":"flats","structure":"frame"}'::jsonb || e.inputs;
