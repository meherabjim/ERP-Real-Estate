-- 2026-12-18: BNBC 2020 Part 6 [VERIFY with the engineer].
-- 1. The floor finish load is 1.5 kN/m² (Part 6, Section 2.2; src/estimator/loads.ts). Saved estimates keep their own
--    value; only the starting value of a new estimate changes.
-- 2. A pile's value from SPT readings is the lower of the usual method and BNBC 2020 (Part 6, Chapter 3, pile
--    foundations) for clay and silt: skin friction 1.67 N kPa, at most 70; end bearing clay 45 N kPa, silt 40 N kPa at
--    most 300. Sand is unchanged. The safety factor stays 3 (2.0 only with a passed load test). The same as
--    src/estimator/assumedSoil.ts sptBoth.

update public.estimator_inputs set default_value = '1.5' where key = 'finishLoad' and default_value = '1';

-- One borehole's allowable load on a bored pile by one method: false the usual one, true BNBC 2020.
create function app.spt_capacity_method(p_borehole uuid, p_diameter numeric, p_length numeric, p_bnbc boolean) returns numeric
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  r record; v_prev numeric := 0; v_skin numeric := 0; v_dz numeric; v_f numeric;
  v_tip record; v_fine numeric; v_base numeric; v_area numeric := pi() * p_diameter * p_diameter / 4;
begin
  if p_diameter <= 0 or p_length <= 0 then return null; end if;
  -- The readings must reach the pile tip.
  if coalesce((select max(depth_m) from public.spt_readings where borehole_id = p_borehole), 0) < p_length - 0.05 then return null; end if;
  for r in select depth_m, soil, least(coalesce(n_corrected, n60, n_field), 50) as n from public.spt_readings
           where borehole_id = p_borehole order by depth_m loop
    exit when v_prev >= p_length;
    v_dz := least(p_length, r.depth_m) - v_prev;
    v_prev := r.depth_m;
    continue when v_dz <= 0;
    v_f := case when r.soil = 'sand' then least(1.0 * r.n, 100)
                when p_bnbc then least(1.67 * r.n, 70)
                else least(0.5 * 6 * r.n, 100) end;
    v_skin := v_skin + v_f * pi() * p_diameter * v_dz;
  end loop;
  select soil, least(coalesce(n_corrected, n60, n_field), 50) as n into v_tip from public.spt_readings
  where borehole_id = p_borehole order by abs(depth_m - p_length), depth_m limit 1;
  v_fine := case when not p_bnbc then 9 * 6 * v_tip.n
                 when v_tip.soil = 'silt' then least(40 * v_tip.n, 300)
                 else 45 * v_tip.n end;
  v_base := case when v_tip.soil = 'sand' then least(13.3 * v_tip.n * p_length / p_diameter, 133 * v_tip.n) else v_fine end * v_area;
  return greatest(0, (v_skin + v_base - 24 * v_area * p_length) / 3);
end $$;

revoke all on function app.spt_capacity_method(uuid, numeric, numeric, boolean) from public, anon, authenticated, service_role;

-- The design value: the lower of the two.
create or replace function app.spt_capacity_kn(p_borehole uuid, p_diameter numeric, p_length numeric) returns numeric
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select least(app.spt_capacity_method(p_borehole, p_diameter, p_length, false), app.spt_capacity_method(p_borehole, p_diameter, p_length, true));
$$;

-- As 20260101004700, and for a value worked out from SPT readings the weakest borehole's value by each method
-- (spt_usual_kn, spt_bnbc_kn), so the estimate shows both.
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
  v_low_id uuid;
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
    elsif v_low_kn is null or v_kn < v_low_kn then v_low_kn := v_kn; v_low_code := v_hole.code; v_low_id := v_hole.id; end if;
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
    'spt_usual_kn', case when v_spt and v_low_id is not null then trunc(app.spt_capacity_method(v_low_id, p_diameter, p_length, false), 1) end,
    'spt_bnbc_kn', case when v_spt and v_low_id is not null then trunc(app.spt_capacity_method(v_low_id, p_diameter, p_length, true), 1) end,
    'conclusion_kn', trunc(v_conclusion, 1), 'conclusion_above', coalesce(v_conclusion_high > v_low_kn, false),
    'fs_used', case when v_spt then 3 else r.fs_used end, 'fs_stated', v_fs, 'fs_adjusted_kn', trunc(v_adjusted, 1),
    'load_tested', v_tested, 'allowable_kn', trunc(v_low_kn * v_factor, 1),
    'strict_kn', trunc(least(v_low_kn, coalesce(v_conclusion, v_low_kn), v_adjusted) * v_factor, 1),
    'signed', r.signature_status = 'signed', 'storeys', r.storeys,
    'fs_exception', r.fs_exception is not null and v_fs = r.fs_exception);
end $$;
