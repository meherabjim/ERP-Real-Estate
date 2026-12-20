-- A saved estimate keeps a snapshot of its result: the total, the cost per sq ft, the built-up area, the foundation
-- and the bearing capacity with where it came from (the soil report, the user, or the default). When the estimate
-- is opened later and the rules or rates have changed the total, the page shows the old and the new total side by side.
-- Additive only: one nullable column and one function. Estimates saved before this have no snapshot (null).

alter table public.estimates add column totals jsonb;

-- Stores the snapshot for the revision just saved. It does not count as a change (the revision stays), so the next
-- save is not refused as changed elsewhere.
create function public.set_estimate_totals(p_id uuid, p_revision integer, p_totals jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v public.estimates;
begin
  if not app.has_module('construction') then perform app.fail('access_denied'); end if;
  if p_totals is null or jsonb_typeof(p_totals) <> 'object' or length(p_totals::text) > 4000
     or jsonb_typeof(p_totals -> 'total') is distinct from 'number' then
    perform app.fail('invalid_value');
  end if;
  select * into v from public.estimates where id = p_id for update;
  if v.id is null or v.archived or not (v.created_by = v_me or app.is_admin()) then perform app.fail('not_found'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  update public.estimates set totals = p_totals where id = p_id;
end $$;

revoke all on function public.set_estimate_totals(uuid, integer, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_estimate_totals(uuid, integer, jsonb) to authenticated;
