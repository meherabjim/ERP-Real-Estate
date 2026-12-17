-- After step 9 of the estimate plan: footings can sit deeper than 1.5 m, down to firm ground, when the soil report
-- shows soft ground on top. The depth is worked out by the app (chooseFoundation), right after "Load of one part".
-- Empty means the usual 1.5 m, so saved estimates do not change.

update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'footingLoad');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select 'footingDepth', sort + 1, 'number', 1.5, 10, '{}', true, 'null', null
  from public.estimator_inputs where key = 'footingLoad'
on conflict (key) do nothing;
