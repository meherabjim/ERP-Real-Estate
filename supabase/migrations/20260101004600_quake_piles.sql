-- Piles for earthquakes: from 4 floors, the edge and corner columns of a building on piles also carry the push of an
-- earthquake (the simple method of the building code), and their piles are sized for it. On in new estimates.
-- Saved estimates keep their piles: they get it turned off, and can turn it on.
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('withQuakePiles', 173, 'yes_no', null, null, '{}', false, 'true', null)
on conflict (key) do nothing;

update public.estimates e set inputs = '{"withQuakePiles":false}'::jsonb || e.inputs;
