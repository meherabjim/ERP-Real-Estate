-- One admin, and everyone else is a user (the owner's decision, 2026-12-02). Only the admin does construction work.
--  * Staff become users. Their accounts and everything they recorded stay. Construction and application work
--    needs the staff role, so they can no longer do it. Project team rows stay, but no longer give any access.
--  * Nobody can be made staff, or a second active admin, any more.
--  * The account behind the admin button becomes a user once it is switched off and another admin is active.
--  * On a project where the admin works alone, the admin may do every step of a contractor's bill or a purchase
--    request. Who did each step is still recorded. This replaces the check by a second person.

create function app.solo_admin(p_project uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() and not exists (
    select 1 from public.build_team t join public.profiles p on p.id = t.user_id
    where t.project_id = p_project and p.role = 'staff' and p.active)
$$;

update public.profiles set role = 'landowner', queues = '{}', can_verify_cash = null where role = 'staff';

update public.profiles p set role = 'landowner', can_see_personal = false
from auth.users u
where u.id = p.id and u.email = 'admin@button.invalid' and p.role = 'super_admin' and not p.active
  and exists (select 1 from public.profiles o where o.role = 'super_admin' and o.active and o.id <> p.id);

create or replace function public.admin_update_user(p_user uuid, p_role text, p_active boolean, p_can_pay_online boolean,
  p_can_pay_cash boolean, p_threshold numeric, p_no_limit boolean, p_can_verify_cash boolean,
  p_modules text[], p_queues text[]) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid; v_role text := case when p_role in ('investor','contractor','tenant','staff') then 'landowner' else p_role end;
begin
  -- One change at a time, so two admins cannot demote each other at the same moment.
  perform pg_advisory_xact_lock(hashtext('admin_update_user'));
  v_me := app.require_admin();
  -- An admin cannot demote or deactivate themselves, so one active admin always remains.
  if p_user = v_me and (v_role <> 'super_admin' or p_active is not true) then perform app.fail('own_account'); end if;
  if p_threshold < 0 then perform app.fail('invalid_amount'); end if;
  -- There is only ever one active admin.
  if v_role = 'super_admin' and p_active and p_user <> v_me then perform app.fail('one_admin'); end if;
  update public.profiles set
    role = v_role, active = p_active, can_pay_online = p_can_pay_online, can_pay_cash = p_can_pay_cash,
    approval_threshold = p_threshold, no_approval_limit = coalesce(p_no_limit, false),
    can_verify_cash = p_can_verify_cash, modules = p_modules,
    queues = '{}'
  where id = p_user;
  if not found then perform app.fail('not_found'); end if;
end $$;

create or replace function public.decide_build_request(p_id uuid, p_approve boolean, p_quote uuid, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.build_requests := app.lock_request(p_id); v_price numeric; v_note text := trim(coalesce(p_note, ''));
begin
  if p_approve is null then perform app.fail('invalid_value'); end if;
  if v.status <> 'requested' then perform app.fail('request_decided'); end if;
  if v.requested_by = v_me and not app.solo_admin(v.project_id) then perform app.fail('own_request'); end if;
  if p_approve then
    select unit_price into v_price from public.build_quotes where id = p_quote and request_id = p_id;
    if v_price is null then perform app.fail('quote_required'); end if;
    if v_price > (select min(unit_price) from public.build_quotes where request_id = p_id) and length(v_note) < 3 then
      perform app.fail('quote_reason');
    end if;
  elsif length(v_note) < 3 then
    perform app.fail('reason_required');
  end if;
  update public.build_requests set status = case when p_approve then 'approved' else 'rejected' end,
    quote_id = case when p_approve then p_quote end, decision_note = v_note, decided_by = v_me, decided_at = now() where id = p_id;
  perform app.notify(v.requested_by, 'build_request_decided',
    v.ref_no || case when p_approve then ': কেনার অনুমোদন দেওয়া হয়েছে' else ': কেনার অনুমোদন দেওয়া হয়নি' end,
    v.ref_no || case when p_approve then ': purchase approved' else ': purchase not approved' end,
    '/construction/' || v.project_id || '?tab=requests');
end $$;

create or replace function public.certify_build_bill(p_id uuid, p_percent numeric, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_bills := app.lock_bill(p_id); v_note text := trim(coalesce(p_note, ''));
begin
  if not app.build_can(v.project_id, 'certify') then perform app.fail('access_denied'); end if;
  if v.status <> 'submitted' then perform app.fail('bill_wrong_step'); end if;
  if v.submitted_by = auth.uid() and not app.solo_admin(v.project_id) then perform app.fail('own_bill'); end if;
  if p_percent is null or p_percent <> round(p_percent, 2) or p_percent > v.claimed_pct or p_percent <= app.contract_done(v.contract_id) then
    perform app.fail('bill_percent');
  end if;
  if p_percent < v.claimed_pct and length(v_note) < 3 then perform app.fail('reason_required'); end if;
  update public.build_bills set status = 'certified', certified_pct = p_percent, certified_by = auth.uid(), certify_note = v_note where id = p_id;
  perform app.notify_admins('build_bill', v.ref_no || ': বিল অনুমোদনের অপেক্ষায়', v.ref_no || ': a bill needs approval',
    '/construction/' || v.project_id || '?tab=bills');
end $$;

create or replace function public.decide_build_bill(p_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_admin();
  v public.build_bills := app.lock_bill(p_id);
  c public.build_contracts;
  v_plan public.build_plans;
  v_before numeric;
  v_total numeric;
  v_total_before numeric;
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_note text := trim(coalesce(p_note, ''));
begin
  if p_approve is null then perform app.fail('invalid_value'); end if;
  select * into c from public.build_contracts where id = v.contract_id for update;
  if not p_approve then
    if v.status not in ('submitted','certified') then perform app.fail('bill_wrong_step'); end if;
    if length(v_note) < 3 then perform app.fail('reason_required'); end if;
    update public.build_bills set status = 'rejected', decision_note = v_note, decided_by = v_me where id = p_id;
  else
    if v.status <> 'certified' then perform app.fail('bill_wrong_step'); end if;
    if v_me in (v.submitted_by, v.certified_by) and not app.solo_admin(v.project_id) then perform app.fail('own_bill'); end if;
    select * into v_plan from public.build_plans where project_id = v.project_id;
    perform app.check_build_day(v_plan, v_today);
    -- Each bill is the difference between two rounded totals, so all the bills add up to exactly the contract amount.
    v_before := app.contract_done(c.id);
    v_total := round(c.amount * v.certified_pct / 100, 2);
    v_total_before := round(c.amount * v_before / 100, 2);
    if v_total <= v_total_before then perform app.fail('bill_percent'); end if;
    update public.build_bills set status = 'approved', decision_note = v_note, decided_by = v_me, gross = v_total - v_total_before,
      retention = round(v_total * c.retention_pct / 100, 2) - round(v_total_before * c.retention_pct / 100, 2) where id = p_id;
    insert into public.build_costs (project_id, day, item_key, stage_id, supplier_id, quantity, unit_price, invoice_no, request_key, created_by, bill_id)
    values (v.project_id, v_today, 'contract_work', c.stage_id, c.supplier_id, 1, v_total - v_total_before, v.ref_no, gen_random_uuid(), v_me, p_id);
  end if;
  perform app.notify(v.submitted_by, 'build_bill_decided',
    v.ref_no || case when p_approve then ': বিল অনুমোদিত হয়েছে' else ': বিল অনুমোদিত হয়নি' end,
    v.ref_no || case when p_approve then ': bill approved' else ': bill not approved' end,
    '/construction/' || v.project_id || '?tab=bills');
end $$;

revoke all on function app.solo_admin(uuid) from public, anon, authenticated, service_role;
