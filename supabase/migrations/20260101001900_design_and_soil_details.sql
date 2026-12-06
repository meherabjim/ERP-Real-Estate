-- Part 3 and Part 4 of the owner's brief: details the engineer must record, with reasons.
--  * Step 6 (structural design) is signed with the pile design: count, type, diameter, length and the load test decision.
--  * Soil reports record each borehole's date and season, whether each lab test was done, and any engineer's
--    exception to the design groundwater level or the safety factor for sand, always with a reason.
-- Nothing already signed or saved is changed.

-- Step 6 ------------------------------------------------------------------------------------------------------------

alter table public.build_gate_signs add column design jsonb check (design is null or jsonb_typeof(design) = 'object');

create function app.check_gate_design() returns trigger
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
     or coalesce(d ->> 'load_test', '') not in ('required', 'not_required') then
    perform app.fail('design_required');
  end if;
  if d ->> 'load_test' = 'not_required' and length(trim(coalesce(d ->> 'load_test_reason', ''))) < 5 then perform app.fail('reason_required'); end if;
  new.design := jsonb_build_object(
    'pile_count', (d ->> 'pile_count')::integer, 'pile_type', d ->> 'pile_type',
    'diameter_m', round((d ->> 'diameter_m')::numeric, 3), 'length_m', round((d ->> 'length_m')::numeric, 2),
    'load_test', d ->> 'load_test', 'load_test_reason', app.mask_text(left(trim(coalesce(d ->> 'load_test_reason', '')), 500)));
  return new;
end $$;
create trigger b_check_design before insert on public.build_gate_signs for each row execute function app.check_gate_design();

drop function public.sign_build_gate(uuid, text, date, text, text, text, text);
create function public.sign_build_gate(p_project uuid, p_gate text, p_day date, p_signed_by text, p_role text, p_license text, p_note text,
  p_design jsonb default null) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  if length(trim(coalesce(p_role, ''))) not between 2 and 120 then perform app.fail('gate_sign_missing'); end if;
  perform set_config('erp.gate_role', trim(p_role), true);   -- only for this transaction
  perform set_config('erp.gate_design', coalesce(p_design::text, ''), true);
  perform app.sign_gate(p_project, p_gate, p_day, p_signed_by, p_license, p_note);
  perform set_config('erp.gate_role', '', true);
  perform set_config('erp.gate_design', '', true);
end $$;

-- Soil reports -------------------------------------------------------------------------------------------------------

alter table public.boreholes
  add column drilled_on date check (drilled_on between date '1950-01-01' and date '2100-01-01'),
  add column season text check (season in ('dry', 'monsoon'));
alter table public.soil_reports
  add column lab_status jsonb not null default '{}' check (jsonb_typeof(lab_status) = 'object'),
  add column design_groundwater_m numeric check (design_groundwater_m between 0 and 60),
  add column groundwater_reason text not null default '' check (length(groundwater_reason) <= 500),
  add column fs_exception numeric check (fs_exception between 1 and 6),
  add column fs_exception_reason text not null default '' check (length(fs_exception_reason) <= 500),
  add column fs_exception_by text not null default '' check (length(fs_exception_by) <= 200);

-- The new reasons are masked like every other reason.
drop trigger if exists aa_mask on public.soil_reports;
create trigger aa_mask before insert or update on public.soil_reports for each row
  execute function app.mask_columns('check_note', 'groundwater_reason', 'fs_exception_reason');

-- `details`: {"lab_status": {"ucs": "done", ...}, "design_groundwater_m", "groundwater_reason", "fs_exception",
-- "fs_exception_reason", "fs_exception_by", "boreholes": [{"code", "drilled_on", "season"}]}
create function public.save_soil_details(p_id uuid, p_revision integer, p_details jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v public.soil_reports := app.lock_open_report(p_id);
  d jsonb := coalesce(p_details, '{}');
  v_water numeric := (d ->> 'design_groundwater_m')::numeric;
  v_fs numeric := (d ->> 'fs_exception')::numeric;
  h jsonb;
begin
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if jsonb_typeof(d) <> 'object' or jsonb_typeof(coalesce(d -> 'lab_status', '{}')) <> 'object'
     or jsonb_typeof(coalesce(d -> 'boreholes', '[]')) <> 'array' then
    perform app.fail('invalid_value');
  end if;
  if exists (select 1 from jsonb_each_text(coalesce(d -> 'lab_status', '{}')) s
             where s.key not in ('ucs','consolidation','direct_shear','grain_size','atterberg','specific_gravity')
                or s.value not in ('done','not_done','missing')) then
    perform app.fail('invalid_value');
  end if;
  if v_water is not null and (v_water not between 0 and 60 or length(trim(coalesce(d ->> 'groundwater_reason', ''))) < 5) then
    perform app.fail('reason_required');
  end if;
  if v_fs is not null then
    if v_fs not between 1 and 6 or length(trim(coalesce(d ->> 'fs_exception_reason', ''))) < 5 then perform app.fail('reason_required'); end if;
    if length(trim(coalesce(d ->> 'fs_exception_by', ''))) < 5 then perform app.fail('engineer_required'); end if;
  end if;
  update public.soil_reports set
    lab_status = coalesce(d -> 'lab_status', '{}'),
    design_groundwater_m = v_water,
    groundwater_reason = case when v_water is null then '' else left(trim(d ->> 'groundwater_reason'), 500) end,
    fs_exception = v_fs,
    fs_exception_reason = case when v_fs is null then '' else left(trim(d ->> 'fs_exception_reason'), 500) end,
    fs_exception_by = case when v_fs is null then '' else left(trim(d ->> 'fs_exception_by'), 200) end,
    revision = revision + 1, updated_at = now()
  where id = p_id;
  for h in select * from jsonb_array_elements(coalesce(d -> 'boreholes', '[]')) loop
    if (h ->> 'drilled_on')::date > (now() at time zone 'Asia/Dhaka')::date then perform app.fail('invalid_date'); end if;
    if coalesce(h ->> 'season', '') not in ('', 'dry', 'monsoon') then perform app.fail('invalid_value'); end if;
    update public.boreholes set drilled_on = (h ->> 'drilled_on')::date, season = nullif(h ->> 'season', '')
    where report_id = p_id and code = trim(h ->> 'code');
    if not found then perform app.fail('not_found'); end if;
  end loop;
end $$;

create or replace function public.pile_capacity(p_report uuid, p_pile_type text, p_diameter numeric, p_length numeric)
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  r public.soil_reports;
  v_total integer;
  v_missing text[];
  v_low record;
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

  -- 5 mm and 5 cm allow for rounding, such as 60 ft (18.288 m) entered as 18.3 m.
  with matched as (
    select b.code, b.id, (select min(c.value_kn) from public.pile_capacities c
      where c.borehole_id = b.id and c.pile_type = p_pile_type
        and abs(c.diameter_m - p_diameter) <= 0.005 and abs(c.depth_m - p_length) <= 0.05) as kn
    from public.boreholes b where b.report_id = p_report
  )
  select count(*)::integer, coalesce(array_agg(code order by code) filter (where kn is null), '{}')
  into v_total, v_missing from matched;
  if v_total = 0 or cardinality(v_missing) > 0 then
    return jsonb_build_object('complete', false, 'boreholes', v_total, 'missing', to_jsonb(v_missing));
  end if;

  select b.code, c.value_kn as kn into v_low
  from public.boreholes b join public.pile_capacities c on c.borehole_id = b.id
  where b.report_id = p_report and c.pile_type = p_pile_type
    and abs(c.diameter_m - p_diameter) <= 0.005 and abs(c.depth_m - p_length) <= 0.05
  order by c.value_kn, b.code limit 1;

  select min(value_kn), max(value_kn) into v_conclusion, v_conclusion_high from public.pile_conclusions
  where report_id = p_report and pile_type = p_pile_type
    and abs(diameter_m - p_diameter) <= 0.005 and abs(depth_m - p_length) <= 0.05;

  -- If any pile tip is in sand, or its soil is not recorded, use the higher of the two stated factors.
  if (select count(*) from public.boreholes b where b.report_id = p_report and exists (
        select 1 from public.spt_readings s where s.borehole_id = b.id and s.soil <> 'sand'
          and abs(s.depth_m - p_length) <= 0.05)) = v_total then
    v_fs := r.fs_clay;
  else
    -- The engineer can record a written exception, with a reason. It is shown on every check that uses it.
    v_fs := coalesce(r.fs_exception, greatest(r.fs_sand, r.fs_clay));
  end if;
  v_adjusted := v_low.kn * r.fs_used / greatest(r.fs_used, v_fs);

  select coalesce(bool_and(passed) and max(test_load_kn) >= 2 * v_low.kn, false) into v_tested
  from public.load_tests
  where report_id = p_report and pile_type = p_pile_type
    and abs(diameter_m - p_diameter) <= 0.005 and abs(length_m - p_length) <= 0.05;
  v_factor := case when v_tested then 1 else 0.5 end;

  -- Capacities are rounded down, never up.
  return jsonb_build_object(
    'complete', true, 'boreholes', v_total, 'missing', '[]'::jsonb,
    'lowest_borehole', v_low.code, 'design_kn', trunc(v_low.kn, 1),
    'conclusion_kn', trunc(v_conclusion, 1), 'conclusion_above', coalesce(v_conclusion_high > v_low.kn, false),
    'fs_used', r.fs_used, 'fs_stated', v_fs, 'fs_adjusted_kn', trunc(v_adjusted, 1),
    'load_tested', v_tested, 'allowable_kn', trunc(v_low.kn * v_factor, 1),
    'strict_kn', trunc(least(v_low.kn, coalesce(v_conclusion, v_low.kn), v_adjusted) * v_factor, 1),
    'signed', r.signature_status = 'signed', 'storeys', r.storeys,
    'fs_exception', r.fs_exception is not null and v_fs = r.fs_exception);
end $$;

-- Access -------------------------------------------------------------------------------------------------------------

revoke all on function app.check_gate_design(), public.sign_build_gate(uuid, text, date, text, text, text, text, jsonb),
  public.save_soil_details(uuid, integer, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.sign_build_gate(uuid, text, date, text, text, text, text, jsonb),
  public.save_soil_details(uuid, integer, jsonb) to authenticated;
