-- A soil report uploaded for a new estimate belongs to that estimate. If the estimate is never saved, the report is
-- taken off the list when the person starts another new estimate, so it is not carried over to it. It is archived
-- (hidden), the same as "Remove from list", not deleted. Reports of a project, and reports a saved estimate uses, stay.

create function public.forget_unsaved_soil_reports() returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v_count integer;
begin
  update public.soil_reports r set archived = true
  where r.created_by = v_me and r.project_id is null and not r.archived
    and not exists (select 1 from public.estimates e where e.soil_report_id = r.id);
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.forget_unsaved_soil_reports() from public, anon, authenticated, service_role;
grant execute on function public.forget_unsaved_soil_reports() to authenticated;
