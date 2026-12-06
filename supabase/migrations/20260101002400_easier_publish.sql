-- A project can be published with only what is really needed (the owner's decision, 2026-12-06): it must stand
-- on approved land. The place, description, English text, map position and photo can be added later. Missing
-- English text shows the Bangla text instead, and a project without a photo shows a building icon.
create or replace function app.check_publishable(p_project uuid) returns void
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if not exists (select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
                 where a.project_id = p_project and s.kind = 'approved') then
    perform app.fail('project_needs_land');
  end if;
end $$;
