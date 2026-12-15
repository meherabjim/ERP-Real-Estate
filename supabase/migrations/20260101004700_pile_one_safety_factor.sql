-- Pile capacity with one safety factor, not two. Until now a pile's value was the report's allowable value (which
-- already has a safety factor of 2.5 to 3) and then halved again when there was no load test. That roughly doubled
-- the number of piles. Now the report's value is used as it is, and a passed load test in the report lets the factor
-- come down to 2.0. The estimate adds a visible contingency on the piles instead (foundationContingencyPct), and the
-- engineer can set the safety factor used for values worked out from SPT readings (pileSafetyFactor).
-- [VERIFY with the engineer against BNBC 2020 Part 6.]

create or replace function public.pile_capacity(p_report uuid, p_pile_type text, p_diameter numeric, p_length numeric)
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  r public.soil_reports;
  v_total integer;
  v_missing text[];
  v_hole record;
  v_kn numeric;
  v_low_kn numeric;
  v_low_code text;
  v_spt boolean;
  v_conclusion numeric;
  v_conclusion_high numeric;
  v_fs numeric;
  v_adjusted numeric;
  v_tested boolean;
  v_factor numeric;
  v_test_kn numeric;
begin
  perform app.require_user();
  select * into r from public.soil_reports where id = p_report;
  if r.id is null or not app.can_see_soil(p_report) then perform app.fail('not_found'); end if;

  -- Each borehole's value: from the report's table, or else from its SPT readings (bored piles only).
  -- 5 mm and 5 cm allow for rounding, such as 60 ft (18.288 m) entered as 18.3 m.
  v_total := 0; v_missing := '{}'; v_spt := false; 
  for v_hole in select id, code from public.boreholes where report_id = p_report order by code loop
    v_total := v_total + 1;
    select min(c.value_kn) into v_kn from public.pile_capacities c
    where c.borehole_id = v_hole.id and c.pile_type = p_pile_type
      and abs(c.diameter_m - p_diameter) <= 0.005 and abs(c.depth_m - p_length) <= 0.05;
    if v_kn is null and p_pile_type = 'bored' then
      v_kn := app.spt_capacity_kn(v_hole.id, p_diameter, p_length);
      if v_kn is not null then v_spt := true; end if;
    end if;
    if v_kn is null then v_missing := v_missing || v_hole.code;
    elsif v_low_kn is null or v_kn < v_low_kn then v_low_kn := v_kn; v_low_code := v_hole.code; end if;
  end loop;
  if v_total = 0 or cardinality(v_missing) > 0 then
    return jsonb_build_object('complete', false, 'boreholes', v_total, 'missing', to_jsonb(v_missing));
  end if;

  select min(value_kn), max(value_kn) into v_conclusion, v_conclusion_high from public.pile_conclusions
  where report_id = p_report and pile_type = p_pile_type
    and abs(diameter_m - p_diameter) <= 0.005 and abs(depth_m - p_length) <= 0.05;

  if v_spt then
    -- Worked out here with a safety factor of 3, which is already stricter than the report's.
    v_fs := 3;
    v_adjusted := v_low_kn;
  else
    -- If any pile tip is in sand, or its soil is not recorded, use the higher of the two stated factors.
    if (select count(*) from public.boreholes b where b.report_id = p_report and exists (
          select 1 from public.spt_readings s where s.borehole_id = b.id and s.soil <> 'sand'
            and abs(s.depth_m - p_length) <= 0.05)) = v_total then
      v_fs := r.fs_clay;
    else
      v_fs := coalesce(r.fs_exception, greatest(r.fs_sand, r.fs_clay));
    end if;
    v_adjusted := v_low_kn * r.fs_used / greatest(r.fs_used, v_fs);
  end if;

  select coalesce(bool_and(passed) and max(test_load_kn) >= 2 * v_low_kn, false), max(test_load_kn) into v_tested, v_test_kn
  from public.load_tests
  where report_id = p_report and pile_type = p_pile_type
    and abs(diameter_m - p_diameter) <= 0.005 and abs(length_m - p_length) <= 0.05;
  -- One safety factor only. The report's values (and the SPT values, worked out with a factor of 3) already have it,
  -- so they are used as they are. A passed load test lets the factor come down to 2.0, but never past half the load
  -- the test pile carried: the test must still reach twice the value used.
  v_factor := case when v_tested
    then least((case when v_spt then 3 else greatest(r.fs_used, v_fs) end) / 2.0, v_test_kn / (2 * v_low_kn))
    else 1 end;

  -- Capacities are rounded down, never up.
  return jsonb_build_object(
    'complete', true, 'boreholes', v_total, 'missing', '[]'::jsonb,
    'lowest_borehole', v_low_code, 'design_kn', trunc(v_low_kn, 1), 'from_spt', v_spt,
    'conclusion_kn', trunc(v_conclusion, 1), 'conclusion_above', coalesce(v_conclusion_high > v_low_kn, false),
    'fs_used', case when v_spt then 3 else r.fs_used end, 'fs_stated', v_fs, 'fs_adjusted_kn', trunc(v_adjusted, 1),
    'load_tested', v_tested, 'allowable_kn', trunc(v_low_kn * v_factor, 1),
    'strict_kn', trunc(least(v_low_kn, coalesce(v_conclusion, v_low_kn), v_adjusted) * v_factor, 1),
    'signed', r.signature_status = 'signed', 'storeys', r.storeys,
    'fs_exception', r.fs_exception is not null and v_fs = r.fs_exception);
end $$;

-- The two new settings, right after the load test. Saved estimates keep their totals: they get no contingency (they
-- can add it) and the safety factor of 3 used so far.
update public.estimator_inputs set sort = sort + 2 where sort >= 176;
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('pileSafetyFactor', 176, 'number', 2, 5, '{}', false, '3', null),
  ('foundationContingencyPct', 177, 'number', 0, 50, '{}', false, '10', null)
on conflict (key) do nothing;

update public.estimates e set inputs = '{"pileSafetyFactor":3,"foundationContingencyPct":0}'::jsonb || e.inputs;
