-- The land area can be entered in katha, sq ft or decimal (shotok). The value keeps its key (plotKatha) and the unit
-- is chosen beside it; the form checks the range for each unit, so the database allows up to 100,000 (sq ft).
update public.estimator_inputs set max_value = 100000, updated_at = now() where key = 'plotKatha';
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value)
values ('landUnit', 6, 'choice', null, null, array['katha', 'sqft', 'decimal'], false, '"katha"')
on conflict (key) do nothing;
-- Saved estimates were entered in katha.
update public.estimates set inputs = '{"landUnit":"katha"}'::jsonb || inputs where not inputs ? 'landUnit';
