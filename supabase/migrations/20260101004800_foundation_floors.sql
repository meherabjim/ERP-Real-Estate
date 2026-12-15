-- Floors built now and floors the foundation is designed for.
--  * `floors` stays the floors built now. A new input, foundationFloors, is the floors the piles and pile caps are
--    designed for (empty = the same as floors; higher for floors added later; 0 = no piles, footings instead).
--  * The pile design signed at step 6 now records the floors it was made for. An estimate uses a signed design only
--    for the same number of floors; for any other number it works the piles out again and says so. Designs signed
--    before this have no floors: they are used as before, with a note that their floors are not known.
--    The floors are optional here so older callers keep working; the sign dialog asks for them.

create or replace function app.check_gate_design() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
declare d jsonb := nullif(current_setting('erp.gate_design', true), '')::jsonb;
begin
  if new.gate <> 'structure' then
    new.design := null;
    return new;
  end if;
  if d is null or jsonb_typeof(d) <> 'object'
     or (d ->> 'pile_count') !~ '^[0-9]{1,4}$' or (d ->> 'pile_count')::integer < 1
     or coalesce(d ->> 'pile_type', '') not in ('bored', 'precast')
     or (d ->> 'diameter_m') !~ '^[0-9]+(\.[0-9]+)?$' or (d ->> 'diameter_m')::numeric not between 0.2 and 2
     or (d ->> 'length_m') !~ '^[0-9]+(\.[0-9]+)?$' or (d ->> 'length_m')::numeric not between 3 and 100
     or coalesce(d ->> 'load_test', '') not in ('required', 'not_required')
     or (d ? 'floors' and d -> 'floors' <> 'null'::jsonb
         and ((d ->> 'floors') !~ '^[0-9]{1,2}$' or (d ->> 'floors')::integer not between 1 and 30)) then
    perform app.fail('design_required');
  end if;
  if d ->> 'load_test' = 'not_required' and length(trim(coalesce(d ->> 'load_test_reason', ''))) < 5 then perform app.fail('reason_required'); end if;
  new.design := jsonb_build_object(
    'pile_count', (d ->> 'pile_count')::integer, 'pile_type', d ->> 'pile_type',
    'diameter_m', round((d ->> 'diameter_m')::numeric, 3), 'length_m', round((d ->> 'length_m')::numeric, 2),
    'load_test', d ->> 'load_test', 'load_test_reason', app.mask_text(left(trim(coalesce(d ->> 'load_test_reason', '')), 500)),
    'floors', (d ->> 'floors')::integer);
  return new;
end $$;

-- Right after the floors. Saved estimates get it empty, so their foundation stays for their own floors.
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('foundationFloors', 11, 'number', 0, 30, '{}', true, 'null', null)
on conflict (key) do nothing;

update public.estimates e set inputs = '{"foundationFloors":null}'::jsonb || e.inputs;
