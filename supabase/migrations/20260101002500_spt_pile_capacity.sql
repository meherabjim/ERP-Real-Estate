-- Pile capacity from the SPT values, for any soil report (the owner's request, 2026-12-06).
-- When a borehole has no capacity table for a pile size, its capacity is worked out from its SPT readings with the
-- Meyerhof (1976) method for bored piles:
--   skin friction:  sand 1.0 x N kPa (at most 100), clay and silt 0.5 x cu with cu = 6 x N kPa (at most 100)
--   end bearing:    sand 13.3 x N x L/D kPa (at most 133 x N), clay and silt 9 x cu
--   allowable load: (skin + end bearing - pile weight) / 3, with N at most 50 and concrete at 24 kN/m3
-- Checked against both real reports that have their own tables: skin about 10% and end bearing about 6% above the
-- consultants' values, so the safety factor here is 3 instead of their 2.5, and the result is below theirs.
-- A capacity table from the report is always used first. Values are never guessed beyond the deepest SPT reading.

create function app.spt_capacity_kn(p_borehole uuid, p_diameter numeric, p_length numeric) returns numeric
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  r record; v_prev numeric := 0; v_skin numeric := 0; v_dz numeric; v_n numeric; v_f numeric;
  v_tip record; v_base numeric; v_area numeric := pi() * p_diameter * p_diameter / 4;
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
    v_f := case when r.soil = 'sand' then least(1.0 * r.n, 100) else least(0.5 * 6 * r.n, 100) end;
    v_skin := v_skin + v_f * pi() * p_diameter * v_dz;
  end loop;
  select soil, least(coalesce(n_corrected, n60, n_field), 50) as n into v_tip from public.spt_readings
  where borehole_id = p_borehole order by abs(depth_m - p_length), depth_m limit 1;
  v_base := case when v_tip.soil = 'sand' then least(13.3 * v_tip.n * p_length / p_diameter, 133 * v_tip.n) else 9 * 6 * v_tip.n end * v_area;
  return greatest(0, (v_skin + v_base - 24 * v_area * p_length) / 3);
end $$;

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

  select coalesce(bool_and(passed) and max(test_load_kn) >= 2 * v_low_kn, false) into v_tested
  from public.load_tests
  where report_id = p_report and pile_type = p_pile_type
    and abs(diameter_m - p_diameter) <= 0.005 and abs(length_m - p_length) <= 0.05;
  v_factor := case when v_tested then 1 else 0.5 end;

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

revoke all on function app.spt_capacity_kn(uuid, numeric, numeric) from public, anon, authenticated, service_role;

-- An example piling work rate, so every estimate shows a piling cost. It is marked as not confirmed until the
-- admin enters a written price from a contractor. Labour and machines for boring, per metre of pile.
update public.estimator_inputs set default_value = '1800' where key = 'rateBoredPile' and default_value = 'null';
