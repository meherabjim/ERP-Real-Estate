-- Soil reports, pile capacity rules, dated prices, and stricter estimates.

-- Soil reports -----------------------------------------------------------------------------
-- Lengths are in metres, forces in kN and pressures in kPa. A force copied from a report keeps
-- its printed value and unit, and the database works out kN. "ton" alone is never accepted:
--   metric_tonne = 1,000 kg = 9.81 kN      short_ton = 2,000 lb = 8.896443 kN
-- Reading a short ton as a metric tonne would overstate pile capacity by about 10%.

create sequence app.soil_report_seq;

create table public.soil_reports (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'SOIL-' || lpad(nextval('app.soil_report_seq')::text, 4, '0'),
  project_id uuid not null references public.projects (id),   -- a report is valid only for its own site
  title text not null check (length(trim(title)) between 2 and 160),
  consultant text not null default '' check (length(consultant) <= 160),
  engineer_name text not null default '' check (length(engineer_name) <= 160),
  license_no text not null default '' check (length(license_no) <= 60),
  report_date date,
  storeys integer check (storeys between 1 and 60),
  groundwater_m numeric check (groundwater_m between 0 and 60),   -- the level in the report summary
  fs_used numeric not null check (fs_used between 1 and 6),       -- used in the capacity tables
  fs_clay numeric not null check (fs_clay between 1 and 6),       -- stated in the method
  fs_sand numeric not null check (fs_sand between 1 and 6),
  signature_status text not null default 'unsigned' check (signature_status in ('unsigned','signed')),
  checked_by uuid references public.profiles (id),
  checked_at timestamptz,
  check_note text not null default '',
  revision integer not null default 1,
  archived boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (signature_status = 'unsigned' or (engineer_name <> '' and license_no <> '' and report_date is not null
         and checked_by is not null and checked_at is not null))
);
create index on public.soil_reports (project_id);

create table public.boreholes (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.soil_reports (id),
  code text not null check (length(trim(code)) between 1 and 20),
  total_depth_m numeric not null check (total_depth_m > 0 and total_depth_m <= 150),
  groundwater_m numeric check (groundwater_m between 0 and 60),
  layers jsonb not null default '[]' check (jsonb_typeof(layers) = 'array'),  -- [{"soil","thickness_m"}]
  unique (report_id, code)
);

create table public.spt_readings (
  id uuid primary key default gen_random_uuid(),
  borehole_id uuid not null references public.boreholes (id) on delete cascade,
  depth_m numeric not null check (depth_m > 0 and depth_m <= 150),
  soil text not null check (soil in ('clay','silt','sand')),   -- the type used in the pile calculation
  n_field numeric not null check (n_field between 0 and 200),
  n60 numeric check (n60 between 0 and 200),                   -- corrected for hammer energy
  n_corrected numeric check (n_corrected between 0 and 200),   -- also corrected for overburden
  unique (borehole_id, depth_m)
);

create table public.soil_lab_tests (
  id uuid primary key default gen_random_uuid(),
  borehole_id uuid not null references public.boreholes (id) on delete cascade,
  test_type text not null check (test_type in ('ucs','consolidation','direct_shear','grain_size','atterberg')),
  -- The same test can appear twice in a report. Keeping both makes a mismatch visible.
  source text not null check (source in ('sheet','summary')),
  sample_no text not null default '' check (length(sample_no) <= 30),
  depth_m numeric not null check (depth_m > 0 and depth_m <= 150),
  results jsonb not null check (jsonb_typeof(results) = 'object'),
  unique (borehole_id, test_type, source, depth_m)
);

create table public.pile_capacities (
  id uuid primary key default gen_random_uuid(),
  borehole_id uuid not null references public.boreholes (id) on delete cascade,
  pile_type text not null check (pile_type in ('bored','precast')),
  diameter_m numeric not null check (diameter_m between 0.2 and 2),
  depth_m numeric not null check (depth_m > 0 and depth_m <= 150),
  skin numeric check (skin >= 0),
  base numeric check (base >= 0),
  weight numeric check (weight >= 0),
  value numeric not null check (value > 0),
  unit text not null check (unit in ('kN','metric_tonne','short_ton')),
  value_kn numeric generated always as
    (value * case unit when 'kN' then 1 when 'metric_tonne' then 9.81 when 'short_ton' then 8.896443 end) stored,
  unique (borehole_id, pile_type, diameter_m, depth_m)
);

create table public.pile_conclusions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.soil_reports (id),
  pile_type text not null check (pile_type in ('bored','precast')),
  diameter_m numeric not null check (diameter_m between 0.2 and 2),
  depth_m numeric not null check (depth_m > 0 and depth_m <= 150),
  value numeric not null check (value > 0),
  unit text not null check (unit in ('kN','metric_tonne','short_ton')),
  value_kn numeric generated always as
    (value * case unit when 'kN' then 1 when 'metric_tonne' then 9.81 when 'short_ton' then 8.896443 end) stored,
  unique (report_id, pile_type, diameter_m, depth_m)
);

-- Only an admin adds these, and they are never changed. A failed test counts until a licensed
-- engineer resolves it outside the app, so any failed test for a pile size keeps the 50% rule.
create table public.load_tests (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.soil_reports (id),
  pile_type text not null check (pile_type in ('bored','precast')),
  diameter_m numeric not null check (diameter_m between 0.2 and 2),
  length_m numeric not null check (length_m > 0 and length_m <= 150),
  test_load_kn numeric not null check (test_load_kn > 0),
  passed boolean not null,
  test_date date not null,
  engineer_name text not null check (length(trim(engineer_name)) between 2 and 160),
  license_no text not null check (length(trim(license_no)) between 2 and 60),
  recorded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create trigger load_tests_append_only before update or delete or truncate on public.load_tests
  for each statement execute function app.block_change();

-- Questions for the soil engineer. All must be answered before a report can be accepted.
create table public.soil_questions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.soil_reports (id),
  question text not null check (length(trim(question)) between 5 and 1000),
  answer text check (length(trim(answer)) between 3 and 1000),
  answered_by uuid references public.profiles (id),
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  check ((answer is null) = (answered_by is null) and (answer is null) = (answered_at is null))
);

-- Who can see and edit soil reports -----------------------------------------------------------

-- Staff also need to be able to see the project.
create function app.can_edit_soil(p_project uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (coalesce(app.role() = 'staff', false) and app.has_module('construction')
                            and app.can_see_project(p_project))
$$;

-- Contractors see only the reports of projects they work on.
create function app.can_see_soil(p_report uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from public.soil_reports r where r.id = p_report and (
    app.can_edit_soil(r.project_id) or (app.has_module('construction') and exists (
      select 1 from public.project_members m
      where m.project_id = r.project_id and m.user_id = auth.uid() and m.relation = 'contractor'))))
$$;

create function app.can_see_borehole(p_borehole uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from public.boreholes b where b.id = p_borehole and app.can_see_soil(b.report_id))
$$;

-- Locks a report that can still be changed.
create function app.lock_open_report(p_report uuid) returns public.soil_reports
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.soil_reports;
begin
  perform app.require_user();
  select * into v from public.soil_reports where id = p_report and not archived for update;
  if v.id is null or not app.can_see_soil(p_report) then perform app.fail('not_found'); end if;
  if not app.can_edit_soil(v.project_id) then perform app.fail('access_denied'); end if;
  if v.signature_status = 'signed' then perform app.fail('soil_locked'); end if;
  return v;
end $$;

create function app.check_force_units(p_rows jsonb) returns void
language plpgsql immutable set search_path = pg_catalog, app, pg_temp as $$
begin
  if exists (select 1 from jsonb_array_elements(p_rows) e
             where coalesce(e ->> 'unit', '') not in ('kN','metric_tonne','short_ton')) then
    perform app.fail('unit_unclear');
  end if;
end $$;

-- Every result must be a number in a known field, for example qu_kpa for a UCS test.
create function app.lab_ok(p_type text, p_results jsonb) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_typeof(p_results) = 'object' and p_results <> '{}'::jsonb and not exists (
    select 1 from jsonb_each(p_results) e
    where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric < 0
       or not e.key = any (case p_type
         when 'ucs' then array['qu_kpa','strain_pct','moisture_pct','dry_unit_weight']
         when 'consolidation' then array['cc','e0','moisture_pct']
         when 'direct_shear' then array['phi_deg','cohesion_kpa']
         when 'grain_size' then array['sand_pct','silt_pct','clay_pct']
         when 'atterberg' then array['ll_pct','pi_pct','moisture_pct']
         else array[]::text[] end)), false)
$$;

-- Saves the whole report. Rows that did not change stay as they are, so the audit log shows
-- only real changes. p_revision stops one person overwriting another person's work.
create function public.save_soil_report(p_id uuid, p_revision integer, p_doc jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v public.soil_reports;
  v_id uuid := p_id;
  v_project uuid;
  v_hole jsonb;
  v_hole_id uuid;
  v_codes text[];
begin
  if p_doc is null or jsonb_typeof(p_doc) <> 'object'
     or jsonb_typeof(coalesce(p_doc -> 'boreholes', '[]')) <> 'array'
     or jsonb_typeof(coalesce(p_doc -> 'conclusions', '[]')) <> 'array' then
    perform app.fail('invalid_value');
  end if;
  if length(trim(coalesce(p_doc ->> 'title', ''))) < 2 then perform app.fail('name_required'); end if;
  if (p_doc ->> 'report_date')::date > (now() at time zone 'Asia/Dhaka')::date then perform app.fail('invalid_date'); end if;
  v_project := (p_doc ->> 'project_id')::uuid;
  if v_project is null then perform app.fail('project_required'); end if;
  if not app.can_edit_soil(v_project) then perform app.fail('access_denied'); end if;

  if v_id is null then
    insert into public.soil_reports (project_id, title, fs_used, fs_clay, fs_sand, created_by)
    values (v_project, trim(p_doc ->> 'title'), (p_doc ->> 'fs_used')::numeric,
            (p_doc ->> 'fs_clay')::numeric, (p_doc ->> 'fs_sand')::numeric, v_me)
    returning id into v_id;
  else
    v := app.lock_open_report(v_id);
    if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
    -- Estimates rely on a report belonging to their project.
    if v.project_id <> v_project and exists (select 1 from public.estimates where soil_report_id = v_id) then
      perform app.fail('soil_in_use');
    end if;
  end if;

  update public.soil_reports set
    project_id = v_project, title = trim(p_doc ->> 'title'),
    consultant = trim(coalesce(p_doc ->> 'consultant', '')),
    engineer_name = trim(coalesce(p_doc ->> 'engineer_name', '')),
    license_no = trim(coalesce(p_doc ->> 'license_no', '')),
    report_date = (p_doc ->> 'report_date')::date, storeys = (p_doc ->> 'storeys')::integer,
    groundwater_m = (p_doc ->> 'groundwater_m')::numeric,
    fs_used = (p_doc ->> 'fs_used')::numeric, fs_clay = (p_doc ->> 'fs_clay')::numeric,
    fs_sand = (p_doc ->> 'fs_sand')::numeric,
    revision = case when p_id is null then revision else revision + 1 end
  where id = v_id;

  select coalesce(array_agg(trim(h ->> 'code')), '{}') into v_codes
  from jsonb_array_elements(coalesce(p_doc -> 'boreholes', '[]')) h;
  if cardinality(v_codes) <> (select count(distinct c) from unnest(v_codes) c) then perform app.fail('already_exists'); end if;
  delete from public.boreholes where report_id = v_id and code <> all (v_codes);

  for v_hole in select * from jsonb_array_elements(coalesce(p_doc -> 'boreholes', '[]')) loop
    perform app.check_force_units(coalesce(v_hole -> 'capacities', '[]'));
    if exists (select 1 from jsonb_array_elements(coalesce(v_hole -> 'labs', '[]')) l
               where not app.lab_ok(l ->> 'test_type', l -> 'results')) then
      perform app.fail('lab_invalid');
    end if;
    -- An SPT reading or pile below the bottom of the hole is a typing or unit mistake. A lab sample can be
    -- printed that way in the report itself, so it is saved and the automatic checks flag it.
    if exists (select 1 from jsonb_array_elements(coalesce(v_hole -> 'spt', '[]') || coalesce(v_hole -> 'capacities', '[]')) e
               where (e ->> 'depth_m')::numeric > (v_hole ->> 'total_depth_m')::numeric + 0.1) then
      perform app.fail('depth_too_deep', trim(v_hole ->> 'code'));
    end if;

    insert into public.boreholes (report_id, code, total_depth_m, groundwater_m, layers)
    values (v_id, trim(v_hole ->> 'code'), (v_hole ->> 'total_depth_m')::numeric,
            (v_hole ->> 'groundwater_m')::numeric, coalesce(v_hole -> 'layers', '[]'))
    on conflict (report_id, code) do update set total_depth_m = excluded.total_depth_m,
      groundwater_m = excluded.groundwater_m, layers = excluded.layers
    returning id into v_hole_id;

    delete from public.spt_readings s where s.borehole_id = v_hole_id and not exists (
      select 1 from jsonb_to_recordset(coalesce(v_hole -> 'spt', '[]')) as x(depth_m numeric) where x.depth_m = s.depth_m);
    insert into public.spt_readings (borehole_id, depth_m, soil, n_field, n60, n_corrected)
    select v_hole_id, x.depth_m, x.soil, x.n_field, x.n60, x.n_corrected
    from jsonb_to_recordset(coalesce(v_hole -> 'spt', '[]'))
      as x(depth_m numeric, soil text, n_field numeric, n60 numeric, n_corrected numeric)
    on conflict (borehole_id, depth_m) do update set soil = excluded.soil, n_field = excluded.n_field,
      n60 = excluded.n60, n_corrected = excluded.n_corrected;

    delete from public.soil_lab_tests t where t.borehole_id = v_hole_id and not exists (
      select 1 from jsonb_to_recordset(coalesce(v_hole -> 'labs', '[]')) as x(test_type text, source text, depth_m numeric)
      where (x.test_type, x.source, x.depth_m) = (t.test_type, t.source, t.depth_m));
    insert into public.soil_lab_tests (borehole_id, test_type, source, sample_no, depth_m, results)
    select v_hole_id, x.test_type, x.source, coalesce(trim(x.sample_no), ''), x.depth_m, x.results
    from jsonb_to_recordset(coalesce(v_hole -> 'labs', '[]'))
      as x(test_type text, source text, sample_no text, depth_m numeric, results jsonb)
    on conflict (borehole_id, test_type, source, depth_m) do update
      set sample_no = excluded.sample_no, results = excluded.results;

    delete from public.pile_capacities c where c.borehole_id = v_hole_id and not exists (
      select 1 from jsonb_to_recordset(coalesce(v_hole -> 'capacities', '[]'))
        as x(pile_type text, diameter_m numeric, depth_m numeric)
      where (x.pile_type, x.diameter_m, x.depth_m) = (c.pile_type, c.diameter_m, c.depth_m));
    insert into public.pile_capacities (borehole_id, pile_type, diameter_m, depth_m, skin, base, weight, value, unit)
    select v_hole_id, x.pile_type, x.diameter_m, x.depth_m, x.skin, x.base, x.weight, x.value, x.unit
    from jsonb_to_recordset(coalesce(v_hole -> 'capacities', '[]')) as x(pile_type text, diameter_m numeric,
      depth_m numeric, skin numeric, base numeric, weight numeric, value numeric, unit text)
    on conflict (borehole_id, pile_type, diameter_m, depth_m) do update set skin = excluded.skin,
      base = excluded.base, weight = excluded.weight, value = excluded.value, unit = excluded.unit;
  end loop;

  perform app.check_force_units(coalesce(p_doc -> 'conclusions', '[]'));
  delete from public.pile_conclusions c where c.report_id = v_id and not exists (
    select 1 from jsonb_to_recordset(coalesce(p_doc -> 'conclusions', '[]'))
      as x(pile_type text, diameter_m numeric, depth_m numeric)
    where (x.pile_type, x.diameter_m, x.depth_m) = (c.pile_type, c.diameter_m, c.depth_m));
  insert into public.pile_conclusions (report_id, pile_type, diameter_m, depth_m, value, unit)
  select v_id, x.pile_type, x.diameter_m, x.depth_m, x.value, x.unit
  from jsonb_to_recordset(coalesce(p_doc -> 'conclusions', '[]'))
    as x(pile_type text, diameter_m numeric, depth_m numeric, value numeric, unit text)
  on conflict (report_id, pile_type, diameter_m, depth_m) do update set value = excluded.value, unit = excluded.unit;
  return v_id;
end $$;

create function public.add_soil_question(p_report uuid, p_question text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.lock_open_report(p_report);
  if length(trim(coalesce(p_question, ''))) not between 5 and 1000 then perform app.fail('question_required'); end if;
  insert into public.soil_questions (report_id, question) values (p_report, trim(p_question));
end $$;

-- An admin records the engineer's reply. An answer cannot be changed afterwards.
create function public.answer_soil_question(p_id uuid, p_answer text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v_report uuid;
begin
  select report_id into v_report from public.soil_questions where id = p_id;
  if v_report is null then perform app.fail('not_found'); end if;
  perform app.lock_open_report(v_report);
  if length(trim(coalesce(p_answer, ''))) not between 3 and 1000 then perform app.fail('reason_required'); end if;
  update public.soil_questions set answer = trim(p_answer), answered_by = v_me, answered_at = now()
  where id = p_id and answer is null;
  if not found then perform app.fail('append_only'); end if;
end $$;

-- An admin confirms they have seen the signed report. This locks it. It does not replace the signature.
create function public.accept_soil_report(p_id uuid, p_revision integer, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.soil_reports;
begin
  v := app.lock_open_report(p_id);
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if v.engineer_name = '' or v.license_no = '' or v.report_date is null then perform app.fail('soil_signature_missing'); end if;
  if not exists (select 1 from public.boreholes where report_id = p_id) then perform app.fail('boreholes_missing'); end if;
  if not exists (select 1 from public.files where kind = 'soil_report' and ref_id = p_id) then perform app.fail('soil_file_missing'); end if;
  if exists (select 1 from public.soil_questions where report_id = p_id and answer is null) then
    perform app.fail('questions_open');
  end if;
  if length(trim(coalesce(p_note, ''))) not between 3 and 1000 then perform app.fail('reason_required'); end if;
  update public.soil_reports set signature_status = 'signed', checked_by = v_me, checked_at = now(),
    check_note = trim(p_note), revision = revision + 1 where id = p_id;
end $$;

create function public.add_load_test(p_report uuid, p_pile_type text, p_diameter numeric, p_length numeric,
  p_load_kn numeric, p_passed boolean, p_date date, p_engineer text, p_license text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin();
begin
  perform 1 from public.soil_reports where id = p_report and not archived for update;
  if not found then perform app.fail('not_found'); end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Dhaka')::date then perform app.fail('invalid_date'); end if;
  if length(trim(coalesce(p_engineer, ''))) < 2 or length(trim(coalesce(p_license, ''))) < 2 then
    perform app.fail('soil_signature_missing');
  end if;
  insert into public.load_tests (report_id, pile_type, diameter_m, length_m, test_load_kn, passed, test_date,
    engineer_name, license_no, recorded_by)
  values (p_report, p_pile_type, p_diameter, p_length, p_load_kn, p_passed, p_date, trim(p_engineer), trim(p_license), v_me);
end $$;

-- Hides a report that has been replaced by a corrected one. The record is kept.
create function public.archive_soil_report(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  perform 1 from public.soil_reports where id = p_id and not archived for update;
  if not found then perform app.fail('not_found'); end if;
  if exists (select 1 from public.estimates where soil_report_id = p_id and not archived) then
    perform app.fail('soil_in_use');
  end if;
  update public.soil_reports set archived = true where id = p_id;
end $$;

-- Pile capacity ---------------------------------------------------------------------------------
-- This screens a report. It is not a pile design.
--   design_kn     the lowest borehole value at this pile size and depth. Every borehole must have
--                 one. Values are never interpolated, because capacity can fall with depth.
--   allowable_kn  design_kn, or 50% of it without an accepted load test
--   strict_kn     the lowest of three values, with the same 50% rule: the lowest borehole, the
--                 report's conclusion, and the lowest borehole at the safety factor the report
--                 itself states. Estimates use it for warnings until an engineer settles these points.
-- A load test counts only if it reached at least twice the design value. That ratio is an
-- assumption, so a licensed engineer must confirm the test requirement.
create function public.pile_capacity(p_report uuid, p_pile_type text, p_diameter numeric, p_length numeric)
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
    v_fs := greatest(r.fs_sand, r.fs_clay);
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
    'signed', r.signature_status = 'signed', 'storeys', r.storeys);
end $$;

-- A whole report in one request: `doc` in the form save_soil_report() expects, and the capacity
-- of every pile size in it.
create function public.soil_report_data(p_report uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare r public.soil_reports;
begin
  perform app.require_user();
  select * into r from public.soil_reports where id = p_report;
  if r.id is null or not app.can_see_soil(p_report) then perform app.fail('not_found'); end if;
  return jsonb_build_object(
    'doc', jsonb_build_object(
      'project_id', r.project_id, 'title', r.title, 'consultant', r.consultant, 'engineer_name', r.engineer_name,
      'license_no', r.license_no, 'report_date', r.report_date, 'storeys', r.storeys, 'groundwater_m', r.groundwater_m,
      'fs_used', r.fs_used, 'fs_clay', r.fs_clay, 'fs_sand', r.fs_sand,
      'boreholes', coalesce((
        select jsonb_agg(jsonb_build_object(
          'code', b.code, 'total_depth_m', b.total_depth_m, 'groundwater_m', b.groundwater_m, 'layers', b.layers,
          'spt', coalesce((select jsonb_agg(to_jsonb(s) - 'id' - 'borehole_id' order by s.depth_m)
                           from public.spt_readings s where s.borehole_id = b.id), '[]'),
          'labs', coalesce((select jsonb_agg(to_jsonb(t) - 'id' - 'borehole_id' order by t.depth_m, t.test_type, t.source)
                            from public.soil_lab_tests t where t.borehole_id = b.id), '[]'),
          'capacities', coalesce((select jsonb_agg(to_jsonb(c) - 'id' - 'borehole_id' - 'value_kn'
                                    order by c.pile_type, c.depth_m, c.diameter_m)
                                  from public.pile_capacities c where c.borehole_id = b.id), '[]')
        ) order by length(b.code), b.code)  -- BH-10 comes after BH-9
        from public.boreholes b where b.report_id = p_report), '[]'),
      'conclusions', coalesce((select jsonb_agg(to_jsonb(c) - 'id' - 'report_id' - 'value_kn'
                                 order by c.pile_type, c.depth_m, c.diameter_m)
                               from public.pile_conclusions c where c.report_id = p_report), '[]')),
    'sizes', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('capacity',
               public.pile_capacity(p_report, x.pile_type, x.diameter_m, x.depth_m))
             order by x.pile_type, x.depth_m, x.diameter_m)
      from (select c.pile_type, c.diameter_m, c.depth_m
            from public.pile_capacities c join public.boreholes b on b.id = c.borehole_id where b.report_id = p_report
            union
            select pile_type, diameter_m, depth_m from public.pile_conclusions where report_id = p_report) x), '[]'));
end $$;

-- The report file itself ---------------------------------------------------------------------------

alter table public.files drop constraint files_kind_check;
alter table public.files add constraint files_kind_check
  check (kind in ('application_doc','site_photo','nid','receipt','project_photo','soil_report'));

create or replace function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case p_kind
    when 'application_doc' then exists (
      select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
      where a.id = p_ref and s.owner_can_edit and app.acts_as_owner(a.owner_id))
    when 'site_photo' then exists (
      select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
      where a.id = p_ref and s.kind = 'visit' and app.can_work_on(a.id))
    when 'nid' then app.has_consent(p_ref) and ((p_ref = auth.uid() and app.role() is not null) or (
      app.can_manage_person(p_ref) and exists (select 1 from public.profiles where id = p_ref and activated_at is null)))
    when 'receipt' then exists (
      select 1 from public.payments p where p.id = p_ref and p.method = 'cash'
        and p.status in ('awaiting_approval','pending_verification')
        and ((p.payer_id = auth.uid() and app.role() is not null) or app.can_verify_cash()))
    when 'project_photo' then app.is_admin() and exists (select 1 from public.projects where id = p_ref)
    when 'soil_report' then exists (select 1 from public.soil_reports r
      where r.id = p_ref and r.signature_status = 'unsigned' and not r.archived and app.can_edit_soil(r.project_id))
    else false end
$$;

-- The report file can hold names and addresses, so contractors see only the test data.
create or replace function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.role() is not null and case p_kind
    when 'application_doc' then app.can_see_application(p_ref)
    when 'site_photo' then app.can_work_on(p_ref)
    when 'nid' then p_ref = auth.uid() or app.can_manage_person(p_ref)
    when 'receipt' then exists (select 1 from public.payments p where p.id = p_ref and (p.payer_id = auth.uid() or app.can_verify_cash()))
    when 'project_photo' then app.can_see_project(p_ref)
    when 'soil_report' then exists (select 1 from public.soil_reports r where r.id = p_ref and app.can_edit_soil(r.project_id))
    else false end
$$;

-- Dated prices ---------------------------------------------------------------------------------------
-- A rate can be marked as confirmed only with its source and the date of the price.

alter table public.rates add column price_date date;
update public.rates set status = 'example' where status = 'confirmed';

create function app.check_rate() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if new.price_date > (now() at time zone 'Asia/Dhaka')::date then perform app.fail('invalid_date'); end if;
  if new.status = 'confirmed' and (new.price_date is null or trim(new.source_bn) = '' or trim(new.source_en) = '') then
    perform app.fail('price_date_required');
  end if;
  return new;
end $$;
create trigger check_rate before insert or update on public.rates for each row execute function app.check_rate();

-- Stricter estimate inputs ------------------------------------------------------------------------------

update public.estimator_inputs set max_value = 0.75 where key = 'pileDia';
update public.estimator_inputs set default_value = '0.508' where key = 'pileDia' and default_value = '0.4';
update public.estimator_inputs set default_value = '18.3' where key = 'pileLength' and default_value = '15';

-- Precast piles are often square. A round pile of the same width has about 21% less concrete.
insert into public.estimator_inputs (key, sort, kind, choices, default_value) values
  ('pileShape', 171, 'choice', array['round','square'], '"round"');

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, optional, default_value) values
  ('buildingLoad', 172, 'number', 1, 1000000, true, 'null'),       -- from the structural engineer, in kN
  ('pileLabourIncluded', 174, 'yes_no', null, null, false, 'true'),
  ('openingArea', 292, 'number', 0, 5000, true, 'null'),
  ('wallUnderBeam', 294, 'number', 0, 5000, true, 'null'),
  ('brickLength', 302, 'number', 150, 350, false, '241'),          -- in mm
  ('brickWidth', 304, 'number', 70, 200, false, '114'),
  ('brickHeight', 306, 'number', 40, 150, false, '70');

-- Saved estimates get the new inputs. Their other values stay the same, but their totals change,
-- because the corrected formulas no longer count shared volumes twice.
update public.estimates e set inputs =
  (select jsonb_object_agg(i.key, i.default_value) from public.estimator_inputs i
   where i.key in ('pileShape','buildingLoad','pileLabourIncluded','openingArea','wallUnderBeam','brickLength','brickWidth','brickHeight'))
  || e.inputs;

drop function public.estimate_defaults();
create function public.estimate_defaults()
returns table (key text, kind text, min_value numeric, max_value numeric, value jsonb, editable boolean,
               status text, source_bn text, source_en text, price_date date, updated_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select i.key, i.kind, i.min_value, i.max_value,
         case when r.key is not null then to_jsonb(r.value)
              when i.crew_part = 'people' then to_jsonb(c.mistri + c.helpers)
              when i.crew_part = 'output' then to_jsonb(c.daily_output)
              else i.default_value end,
         r.key is null and c.key is null,
         coalesce(r.status, c.status, 'default'),
         coalesce(r.source_bn, c.source_bn, ''), coalesce(r.source_en, c.source_en, ''),
         r.price_date,
         coalesce(r.updated_at, c.updated_at, i.updated_at)
  from public.estimator_inputs i
  left join public.rates r on r.key = i.rate_key
  left join public.crew_templates c on c.key = i.crew_key
  where app.role() is not null
  order by i.sort
$$;

-- Estimates can use a soil report for the same project, and exact copies are refused ---------------------

alter table public.estimates add column soil_report_id uuid references public.soil_reports (id);
create index on public.estimates (soil_report_id);

drop function public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb);
create function public.save_estimate(p_id uuid, p_revision integer, p_name text, p_project uuid,
  p_inputs jsonb, p_confirmed jsonb, p_soil_report uuid default null) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v public.estimates;
  v_key text;
  v_id uuid := p_id;
  v_owner uuid := v_me;
  v_same text;
begin
  if not app.has_module('construction') then perform app.fail('access_denied'); end if;
  if length(trim(coalesce(p_name, ''))) not between 2 and 120 then perform app.fail('name_required'); end if;
  v_key := app.estimate_problem(p_inputs);
  if v_key is not null then perform app.fail('estimate_invalid', v_key); end if;
  if p_confirmed is null or jsonb_typeof(p_confirmed) <> 'object' then perform app.fail('invalid_value'); end if;
  if exists (select 1 from jsonb_object_keys(p_confirmed) k
             where not exists (select 1 from public.estimator_inputs e where e.key = k)) then
    perform app.fail('invalid_value');
  end if;

  if v_id is not null then
    select * into v from public.estimates where id = v_id for update;
    if v.id is null or v.archived or not (v.created_by = v_me or app.is_admin()) then perform app.fail('not_found'); end if;
    if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
    v_owner := v.created_by;
  end if;
  if p_project is not null and p_project is distinct from v.project_id and not app.can_see_project(p_project) then
    perform app.fail('not_found');
  end if;
  -- Locking the report stops it being archived or moved to another project at the same moment.
  if p_soil_report is not null then
    perform 1 from public.soil_reports
    where id = p_soil_report and not archived and project_id = p_project and app.can_see_soil(id) for share;
    if not found then perform app.fail('soil_wrong_project'); end if;
  end if;

  -- One save at a time for each owner, so pressing Save twice cannot create two copies.
  perform pg_advisory_xact_lock(hashtext('estimate:' || v_owner::text));
  select ref_no into v_same from public.estimates
  where created_by = v_owner and not archived and id is distinct from v_id
    and project_id is not distinct from p_project and soil_report_id is not distinct from p_soil_report
    and inputs = p_inputs
  limit 1;
  if v_same is not null then perform app.fail('estimate_duplicate', v_same); end if;

  if v_id is null then
    insert into public.estimates (name, project_id, soil_report_id, inputs, confirmed, created_by)
    values (trim(p_name), p_project, p_soil_report, p_inputs, p_confirmed, v_me) returning id into v_id;
  else
    update public.estimates set name = trim(p_name), project_id = p_project, soil_report_id = p_soil_report,
      inputs = p_inputs, confirmed = p_confirmed, revision = revision + 1 where id = v_id;
  end if;
  return v_id;
end $$;

-- Access ----------------------------------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['soil_reports','boreholes','spt_readings','soil_lab_tests','pile_capacities',
                           'pile_conclusions','load_tests','soil_questions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit()', t);
    execute format('create policy read on public.%I for select to authenticated using (%s)', t,
      case when t = 'soil_reports' then 'app.can_see_soil(id)'
           when t in ('spt_readings','soil_lab_tests','pile_capacities') then 'app.can_see_borehole(borehole_id)'
           else 'app.can_see_soil(report_id)' end);
  end loop;
end $$;
create trigger touch before update on public.soil_reports for each row execute function app.touch();
revoke all on sequence app.soil_report_seq from public, anon, authenticated;

revoke all on function
  app.can_edit_soil(uuid), app.can_see_soil(uuid), app.can_see_borehole(uuid), app.lock_open_report(uuid),
  app.check_force_units(jsonb), app.lab_ok(text, jsonb), app.check_rate(),
  public.save_soil_report(uuid, integer, jsonb), public.add_soil_question(uuid, text),
  public.answer_soil_question(uuid, text), public.accept_soil_report(uuid, integer, text),
  public.add_load_test(uuid, text, numeric, numeric, numeric, boolean, date, text, text),
  public.archive_soil_report(uuid), public.pile_capacity(uuid, text, numeric, numeric),
  public.soil_report_data(uuid),
  public.estimate_defaults(), public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb, uuid)
from public, anon, authenticated, service_role;
grant execute on function
  app.can_edit_soil(uuid), app.can_see_soil(uuid), app.can_see_borehole(uuid),
  public.save_soil_report(uuid, integer, jsonb), public.add_soil_question(uuid, text),
  public.answer_soil_question(uuid, text), public.accept_soil_report(uuid, integer, text),
  public.add_load_test(uuid, text, numeric, numeric, numeric, boolean, date, text, text),
  public.archive_soil_report(uuid), public.pile_capacity(uuid, text, numeric, numeric),
  public.soil_report_data(uuid),
  public.estimate_defaults(), public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb, uuid)
to authenticated;
