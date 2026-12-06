-- Anyone who can use estimates can upload a soil report for their own site, without a project.
-- Soil reports can be up to 25 MB. Other files keep the 5 MB limit.

alter table public.soil_reports
  alter column project_id drop not null,
  -- These are often not known until someone has read the uploaded report. They are never guessed.
  alter column fs_used drop not null, alter column fs_clay drop not null, alter column fs_sand drop not null,
  add column site_name text not null default '' check (length(site_name) <= 200),
  -- A report is valid only for its own site, so the site must always be known.
  add constraint soil_report_site check (project_id is not null or length(trim(site_name)) >= 3);

-- Admins, staff who can edit the project's reports, or the person who added a report without a project.
create function app.can_edit_report(p_report uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from public.soil_reports r where r.id = p_report and (
    app.is_admin()
    or (r.project_id is not null and app.can_edit_soil(r.project_id))
    or (r.project_id is null and r.created_by = auth.uid() and app.has_module('construction'))))
$$;

create or replace function app.can_see_soil(p_report uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.can_edit_report(p_report) or exists (
    select 1 from public.soil_reports r join public.project_members m on m.project_id = r.project_id
    where r.id = p_report and app.has_module('construction') and m.user_id = auth.uid() and m.relation = 'contractor')
$$;

create or replace function app.lock_open_report(p_report uuid) returns public.soil_reports
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.soil_reports;
begin
  perform app.require_user();
  select * into v from public.soil_reports where id = p_report and not archived for update;
  if v.id is null or not app.can_see_soil(p_report) then perform app.fail('not_found'); end if;
  if not app.can_edit_report(p_report) then perform app.fail('access_denied'); end if;
  if v.signature_status = 'signed' then perform app.fail('soil_locked'); end if;
  return v;
end $$;

create or replace function public.save_soil_report(p_id uuid, p_revision integer, p_doc jsonb) returns uuid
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
  if v_project is not null then
    if not app.can_edit_soil(v_project) then perform app.fail('access_denied'); end if;
  else
    if not app.has_module('construction') then perform app.fail('access_denied'); end if;
    if length(trim(coalesce(p_doc ->> 'site_name', ''))) not between 3 and 200 then perform app.fail('site_required'); end if;
  end if;
  -- Pile values mean nothing without the safety factors behind them.
  if ((p_doc ->> 'fs_used') is null or (p_doc ->> 'fs_clay') is null or (p_doc ->> 'fs_sand') is null)
     and (jsonb_array_length(coalesce(p_doc -> 'conclusions', '[]')) > 0 or exists (
       select 1 from jsonb_array_elements(coalesce(p_doc -> 'boreholes', '[]')) h
       where jsonb_array_length(coalesce(h -> 'capacities', '[]')) > 0)) then
    perform app.fail('fs_required');
  end if;

  if v_id is null then
    -- Limits how many of their own reports one customer can add, even if two are sent at once.
    if v_project is null and app.is_customer_role(app.role()) then
      perform pg_advisory_xact_lock(hashtext('soil:' || v_me::text));
      if (select count(*) from public.soil_reports where created_by = v_me and project_id is null and not archived) >= 20 then
        perform app.fail('too_many_reports');
      end if;
    end if;
    insert into public.soil_reports (project_id, site_name, title, fs_used, fs_clay, fs_sand, created_by)
    values (v_project, left(trim(coalesce(p_doc ->> 'site_name', '')), 200), trim(p_doc ->> 'title'), (p_doc ->> 'fs_used')::numeric,
            (p_doc ->> 'fs_clay')::numeric, (p_doc ->> 'fs_sand')::numeric, v_me)
    returning id into v_id;
  else
    v := app.lock_open_report(v_id);
    if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
    -- Estimates rely on a report belonging to their project.
    if v.project_id is not null and v_project is null then perform app.fail('project_required'); end if;
    if v.project_id is distinct from v_project and exists (select 1 from public.estimates where soil_report_id = v_id) then
      perform app.fail('soil_in_use');
    end if;
  end if;

  update public.soil_reports set
    project_id = v_project, site_name = left(trim(coalesce(p_doc ->> 'site_name', '')), 200), title = trim(p_doc ->> 'title'),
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

create or replace function public.soil_report_data(p_report uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare r public.soil_reports;
begin
  perform app.require_user();
  select * into r from public.soil_reports where id = p_report;
  if r.id is null or not app.can_see_soil(p_report) then perform app.fail('not_found'); end if;
  return jsonb_build_object(
    'doc', jsonb_build_object(
      'project_id', r.project_id, 'site_name', r.site_name, 'title', r.title, 'consultant', r.consultant, 'engineer_name', r.engineer_name,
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

create or replace function public.archive_soil_report(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_user();
  -- People can remove their own report while it has no project and has not been accepted.
  if not app.is_admin() and not exists (select 1 from public.soil_reports
    where id = p_id and project_id is null and created_by = auth.uid() and signature_status = 'unsigned'
      and app.can_edit_report(id)) then
    perform app.fail('access_denied');
  end if;
  perform 1 from public.soil_reports where id = p_id and not archived for update;
  if not found then perform app.fail('not_found'); end if;
  if exists (select 1 from public.estimates where soil_report_id = p_id and not archived) then
    perform app.fail('soil_in_use');
  end if;
  update public.soil_reports set archived = true where id = p_id;
end $$;

create or replace function public.save_estimate(p_id uuid, p_revision integer, p_name text, p_project uuid,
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
    where id = p_soil_report and not archived and project_id is not distinct from p_project and app.can_see_soil(id)
      -- Without a project, only the estimate owner's own report can be used.
      and (p_project is not null or created_by = v_owner) for share;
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

-- Files ---------------------------------------------------------------------------------------------

create or replace function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind in ('offer_photo','offer_legal')
    then app.is_admin() and exists (select 1 from public.offers where id = p_ref and status = 'draft')
    when p_kind = 'soil_report' then exists (select 1 from public.soil_reports r
        where r.id = p_ref and r.signature_status = 'unsigned' and not r.archived and app.can_edit_report(r.id))
      -- Limits how much space one report can use.
      and (select count(*) from public.files f where f.kind = 'soil_report' and f.ref_id = p_ref) < 10
    else app.can_add_older_file(p_kind, p_ref) end
$$;

create or replace function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case p_kind when 'offer_photo' then app.can_see_offer(p_ref)
                     when 'offer_legal' then app.is_admin()
                     when 'soil_report' then app.role() is not null and app.can_edit_report(p_ref)
                     else app.can_read_older_file(p_kind, p_ref) end
$$;

update storage.buckets set file_size_limit = 26214400 where id = 'documents';

-- Storage allows 25 MB for every file, so the 5 MB limit for other files is checked here.
create function app.check_file_size() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if new.size > (case when new.kind = 'soil_report' then 26214400 else 5242880 end) then perform app.fail('file_size'); end if;
  if new.kind = 'soil_report' and exists (select 1 from public.soil_reports r join public.profiles p on p.id = r.created_by
      where r.id = new.ref_id and r.project_id is null and app.is_customer_role(p.role)) then
    perform app.notify_admins('soil_uploaded', 'গ্রাহক মাটির রিপোর্ট দিয়েছেন', 'A customer uploaded a soil report', '/soil/' || new.ref_id);
  end if;
  return new;
end $$;
create trigger check_file_size before insert on public.files for each row execute function app.check_file_size();

-- Access -----------------------------------------------------------------------------------------------

-- The replaced functions keep their access.
revoke all on function app.can_edit_report(uuid), app.check_file_size() from public, anon, authenticated, service_role;
grant execute on function app.can_edit_report(uuid) to authenticated;
