-- Very tall buildings and very small rooms (2026-12-18, the sanity grid).
--  * Floors built now go up to 40 (were 20); the floors a foundation is designed for, and the floors a signed pile
--    design records, up to 40 too (were 30).
--  * The smallest area is 25 sq ft (was 100), for one small room such as a guard booth. The app still asks a flat or
--    house for at least 100 sq ft; only one room may be smaller (src/estimator/inputs.ts).
-- Only the limits change: saved estimates keep their values, and every value allowed before is still allowed.

update public.estimator_inputs set max_value = 40 where key = 'floors' and max_value = 20;
update public.estimator_inputs set max_value = 40 where key = 'foundationFloors' and max_value = 30;
update public.estimator_inputs set min_value = 25 where key = 'unitArea' and min_value = 100;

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
         and ((d ->> 'floors') !~ '^[0-9]{1,2}$' or (d ->> 'floors')::integer not between 1 and 40)) then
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
