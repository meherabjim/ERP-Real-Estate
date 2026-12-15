-- The foundation is chosen, not always piles: separate footings, a raft, or piles (design.ts chooseFoundation).
-- "auto" lets the app choose from the floors and the soil; the user can choose a type. Saved estimates with piles
-- keep them (they get "pile"), so their totals do not change; the others get "auto".
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('foundationType', 139, 'choice', null, null, array['auto','footing','mat','pile'], false, '"auto"', null)
on conflict (key) do nothing;

update public.estimates e set inputs = jsonb_build_object('foundationType',
  case when (case when e.inputs ->> 'pileCount' ~ '^[0-9]+(\.[0-9]+)?$' then (e.inputs ->> 'pileCount')::numeric else 0 end) > 0
    then 'pile' else 'auto' end) || e.inputs;
