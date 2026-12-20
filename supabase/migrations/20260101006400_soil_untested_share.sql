-- The soil report's rule for piles without a load test (design round, phase 4B, 2026-12-20): many reports say "If pile
-- load test is not performed then the value of pile capacity should be considered half". The share is read from the
-- PDF when the report is added (soil/readPdf.ts untestedShare) and the estimator uses it when no load test is planned.
-- Additive only: a nullable column and one function. Reports added before keep null, so their estimates do not change.

alter table public.soil_reports add column untested_share numeric
  check (untested_share is null or (untested_share > 0 and untested_share < 1));

create function public.set_soil_untested_share(p_id uuid, p_share numeric) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v public.soil_reports := app.lock_open_report(p_id);
begin
  if p_share is not null and not (p_share > 0 and p_share < 1) then perform app.fail('invalid_value'); end if;
  update public.soil_reports set untested_share = p_share where id = v.id;
end $$;

revoke all on function public.set_soil_untested_share(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.set_soil_untested_share(uuid, numeric) to authenticated;
