-- The plot's length and width as optional estimate fields, and the plot read from a soil report's location sketch
-- (full round, phase 3). Additive only: two new fields with no value, a nullable column and one function. Neither
-- changes any estimate's numbers; they feed the building model and the site plan drawing.

update public.estimator_inputs set sort = sort + 2
  where sort > (select sort from public.estimator_inputs where key = 'landUnit');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, 'number', v.min_value, v.max_value, '{}', true, 'null'::jsonb, null
  from (select sort from public.estimator_inputs where key = 'landUnit') s,
    (values ('plotLength', 1, 5::numeric, 2000::numeric),
            ('plotWidth', 2, 5::numeric, 2000::numeric)) as v(key, n, min_value, max_value)
on conflict (key) do nothing;

-- The plot as read from the sketch when the report was added (soil/soilSketch.ts): its sides, outline and area in
-- feet, and whether it needs confirming. Null for reports added before, or without a readable sketch.
alter table public.soil_reports add column plot_sketch jsonb;

create function public.set_soil_plot(p_id uuid, p_plot jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v public.soil_reports := app.lock_open_report(p_id);
begin
  if p_plot is null or jsonb_typeof(p_plot) <> 'object' or length(p_plot::text) > 20000
     or jsonb_typeof(p_plot -> 'areaSqft') is distinct from 'number' or (p_plot ->> 'areaSqft')::numeric <= 0
     or jsonb_typeof(p_plot -> 'sides') is distinct from 'array' or jsonb_typeof(p_plot -> 'needsConfirmation') is distinct from 'boolean' then
    perform app.fail('invalid_value');
  end if;
  update public.soil_reports set plot_sketch = p_plot where id = v.id;
end $$;

revoke all on function public.set_soil_plot(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_soil_plot(uuid, jsonb) to authenticated;
