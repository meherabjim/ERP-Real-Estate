-- Users see the soil report of a published project (the owner's request, 2026-12-07). The admin decides what is public:
-- a project that is not published shows nothing, and a report stays private until the admin shows it. A report can hold
-- a client's personal details, so it is never shown on its own.

alter table public.soil_reports add column shown boolean not null default false;

-- Signed-in users can read a report that is shown, of a published project, and its PDF. Only reading: using a report
-- in an estimate still needs app.can_see_soil(), as before.
create function app.soil_is_public(p_report uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.role() is not null and exists (
    select 1 from public.soil_reports r join public.projects p on p.id = r.project_id
    where r.id = p_report and r.shown and not r.archived and p.published)
$$;
create function app.can_view_soil(p_report uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.can_see_soil(p_report) or app.soil_is_public(p_report)
$$;
create function app.can_view_borehole(p_borehole uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from public.boreholes b where b.id = p_borehole and app.can_view_soil(b.report_id))
$$;

do $$
declare t text;
begin
  foreach t in array array['soil_reports','boreholes','spt_readings','soil_lab_tests','pile_capacities',
                           'pile_conclusions','load_tests','soil_questions'] loop
    execute format('drop policy read on public.%I', t);
    execute format('create policy read on public.%I for select to authenticated using (%s)', t,
      case when t = 'soil_reports' then 'app.can_view_soil(id)'
           when t in ('spt_readings','soil_lab_tests','pile_capacities') then 'app.can_view_borehole(borehole_id)'
           else 'app.can_view_soil(report_id)' end);
  end loop;
end $$;

-- A shown report's PDF can be opened too. Contractors still see only the test data of a private report, not its file.
alter function app.can_read_file(text, uuid) rename to can_read_file_2800;
create function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.can_read_file_2800(p_kind, p_ref) or (p_kind = 'soil_report' and app.soil_is_public(p_ref))
$$;
-- A policy remembers the function itself, not its name, so it must be pointed at the new one.
drop policy read on public.files;
create policy read on public.files for select to authenticated using (app.can_read_file(kind, ref_id));

create function public.set_soil_report_shown(p_id uuid, p_shown boolean) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  if p_shown is null then perform app.fail('invalid_value'); end if;
  update public.soil_reports set shown = p_shown where id = p_id and project_id is not null;
  if not found then perform app.fail('not_found'); end if;
end $$;

revoke all on function app.can_read_file_2800(text, uuid), app.can_read_file(text, uuid), public.set_soil_report_shown(uuid, boolean),
  app.can_view_soil(uuid), app.can_view_borehole(uuid), app.soil_is_public(uuid)
from public, anon, authenticated, service_role;
grant execute on function app.can_read_file(text, uuid), public.set_soil_report_shown(uuid, boolean),
  app.can_view_soil(uuid), app.can_view_borehole(uuid), app.soil_is_public(uuid) to authenticated;
