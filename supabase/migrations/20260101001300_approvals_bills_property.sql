-- Separate duties, purchase requests, contractor bills, and flats with instalments and rent.

-- Duties ------------------------------------------------------------------------------------------------
-- manager     everything on the project except what only admins can do
-- engineer    work, materials used, and certifying contractors' bills, but no money
-- accountant  costs, suppliers and payments, but no work records
-- site        work, materials used and purchase requests, but no money

alter table public.build_team add column duty text not null default 'manager'
  check (duty in ('manager','engineer','accountant','site'));

create function app.build_can(p_project uuid, p_what text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.in_build_team(p_project) and exists (
    select 1 from public.build_team t where t.project_id = p_project and t.user_id = auth.uid()
      and case p_what when 'money' then t.duty in ('manager','accountant')
                      when 'work' then t.duty in ('manager','engineer','site')
                      when 'certify' then t.duty in ('manager','engineer') else false end))
$$;

-- `p_team` is {"user id": "duty"}. Anyone left out leaves the project.
create function public.set_build_duties(p_project uuid, p_team jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  perform app.lock_build(p_project);
  if jsonb_typeof(p_team) is distinct from 'object' then perform app.fail('invalid_value'); end if;
  if exists (select 1 from jsonb_each_text(p_team) t
             where not exists (select 1 from public.profiles where id::text = t.key and role = 'staff' and active)) then
    perform app.fail('not_found');
  end if;
  delete from public.build_team where project_id = p_project and not p_team ? user_id::text;
  insert into public.build_team (project_id, user_id, duty)
  select p_project, t.key::uuid, t.value from jsonb_each_text(p_team) t
  on conflict (project_id, user_id) do update set duty = excluded.duty where build_team.duty <> excluded.duty;
end $$;

-- These check each entry, whichever function adds it.
create function app.check_money_right() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if auth.uid() is not null and not app.build_can(new.project_id, 'money') then perform app.fail('access_denied'); end if;
  return new;
end $$;
create function app.check_work_right() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if auth.uid() is not null and not app.build_can(new.project_id, 'work') then perform app.fail('access_denied'); end if;
  return new;
end $$;
create trigger a_check_right before insert on public.build_costs for each row execute function app.check_money_right();
create trigger a_check_right before insert on public.supplier_payments for each row execute function app.check_money_right();
create trigger a_check_right before insert on public.build_usage for each row execute function app.check_work_right();
create trigger a_check_right before insert on public.build_diary for each row execute function app.check_work_right();

drop policy read on public.build_costs;
create policy read on public.build_costs for select to authenticated using (app.build_can(project_id, 'money'));
drop policy read on public.supplier_payments;
create policy read on public.supplier_payments for select to authenticated using (app.build_can(project_id, 'money'));
-- The plan includes the budget. Everyone else on the project reads it through my_builds().
drop policy read on public.build_plans;
create policy read on public.build_plans for select to authenticated using (app.build_can(project_id, 'money'));

-- Purchase requests ---------------------------------------------------------------------------------------
-- A limit of 0 means every purchase by staff needs an approved request. No limit means none does.

alter table public.build_plans add column approval_limit numeric(14,2) check (approval_limit >= 0);

create function public.set_build_limit(p_project uuid, p_limit numeric) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  perform app.lock_build(p_project);
  if p_limit < 0 or p_limit <> round(p_limit, 2) or p_limit > 1e11 then perform app.fail('invalid_amount'); end if;
  update public.build_plans set approval_limit = p_limit where project_id = p_project;
end $$;

create sequence app.build_request_seq;
create table public.build_requests (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'REQ-' || lpad(nextval('app.build_request_seq')::text, 5, '0'),
  project_id uuid not null references public.build_plans (project_id),
  item_key text not null references public.build_items (key),
  quantity numeric(14,3) not null check (quantity > 0),
  stage_id uuid references public.build_stages (id),
  needed_by date not null,
  note text not null default '' check (length(note) <= 500),
  status text not null default 'requested' check (status in ('requested','approved','rejected','cancelled')),
  quote_id uuid,
  decision_note text not null default '' check (length(decision_note) <= 500),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  request_key uuid not null unique,
  requested_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'approved') <= (quote_id is not null and decided_by is not null))
);
create index on public.build_requests (project_id);

create table public.build_quotes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.build_requests (id),
  supplier_id uuid not null references public.suppliers (id),
  unit_price numeric(14,2) not null check (unit_price > 0),
  note text not null default '' check (length(note) <= 500),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (request_id, supplier_id),
  unique (request_id, id)
);
alter table public.build_requests add foreign key (id, quote_id) references public.build_quotes (request_id, id);

-- Contractors and their bills ------------------------------------------------------------------------------

insert into public.build_items (key, category, label_bn, label_en, unit_bn, unit_en, sort, active) values
  -- Added only by approved bills, so it cannot be chosen by hand.
  ('contract_work', 'service', 'ঠিকাদারের কাজ', 'Contractor work', 'বিল', 'bills', 440, false);

create sequence app.build_contract_seq;
create table public.build_contracts (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'CON-' || lpad(nextval('app.build_contract_seq')::text, 4, '0'),
  project_id uuid not null references public.build_plans (project_id),
  supplier_id uuid not null references public.suppliers (id),    -- the contractor
  stage_id uuid not null references public.build_stages (id),
  title_bn text not null check (length(trim(title_bn)) between 2 and 160),
  title_en text not null check (length(trim(title_en)) between 2 and 160),
  amount numeric(16,2) not null check (amount > 0),
  -- This part of every bill is kept back until all the work is done.
  retention_pct numeric(5,2) not null check (retention_pct between 0 and 20),
  released_at timestamptz,
  released_by uuid references public.profiles (id),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.build_contracts (project_id);

-- A bill claims how much of the whole contract is done so far.
-- submitted: waiting for an engineer.  certified: waiting for an admin.
create sequence app.build_bill_seq;
create table public.build_bills (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'BILL-' || lpad(nextval('app.build_bill_seq')::text, 5, '0'),
  contract_id uuid not null references public.build_contracts (id),
  project_id uuid not null references public.build_plans (project_id),
  day date not null,
  claimed_pct numeric(5,2) not null check (claimed_pct > 0 and claimed_pct <= 100),
  certified_pct numeric(5,2) check (certified_pct > 0 and certified_pct <= claimed_pct),
  status text not null default 'submitted' check (status in ('submitted','certified','approved','rejected','reversed')),
  gross numeric(16,2),
  retention numeric(16,2),
  note text not null default '' check (length(note) <= 500),
  certify_note text not null default '' check (length(certify_note) <= 500),
  decision_note text not null default '' check (length(decision_note) <= 500),
  submitted_by uuid not null references public.profiles (id),
  certified_by uuid references public.profiles (id),
  decided_by uuid references public.profiles (id),
  request_key uuid not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status not in ('certified','approved','reversed') or (certified_pct is not null and certified_by is not null)),
  check (status not in ('approved','reversed') or (gross is not null and retention is not null and decided_by is not null))
);
create unique index one_open_bill on public.build_bills (contract_id) where status in ('submitted','certified');

alter table public.build_costs
  add column request_id uuid references public.build_requests (id),
  add column bill_id uuid references public.build_bills (id);

-- Labour and government fees have no supplier prices to compare, so the limit does not cover them.
-- Staff cannot get round the limit by splitting a purchase: it counts everything bought of the
-- same item without a request, from 7 days before this date to 7 days after it.
create function app.check_build_cost() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_old public.build_costs; v_limit numeric; v_near numeric;
begin
  if new.reverses is not null then
    select * into v_old from public.build_costs where id = new.reverses;
    new.request_id := v_old.request_id;
    -- A bill and its cost must always agree, so they can only be reversed together.
    if v_old.bill_id is not null and new.bill_id is null then perform app.fail('bill_cost'); end if;
    return new;
  end if;
  if auth.uid() is null or app.is_admin() or new.request_id is not null or new.bill_id is not null then return new; end if;
  select approval_limit into v_limit from public.build_plans where project_id = new.project_id;
  if v_limit is null or (select category from public.build_items where key = new.item_key) in ('labour','fee') then
    return new;
  end if;
  select coalesce(sum(amount), 0) into v_near from public.build_costs
  where project_id = new.project_id and item_key = new.item_key and request_id is null and bill_id is null
    and day between new.day - 7 and new.day + 7;
  if v_near + round(new.quantity * new.unit_price, 2) > v_limit then perform app.fail('request_needed'); end if;
  return new;
end $$;
create trigger b_check_cost before insert on public.build_costs for each row execute function app.check_build_cost();

create function public.add_build_request(p_project uuid, p_item text, p_quantity numeric, p_stage uuid, p_needed_by date,
  p_note text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_plan public.build_plans := app.lock_build(p_project); v_id uuid; v_ref text;
begin
  select id into v_id from public.build_requests where request_key = p_request_key and project_id = p_project;
  if v_id is not null then return v_id; end if;
  if v_plan.status = 'finished' then perform app.fail('build_not_running'); end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity, 3) or p_quantity > 1e9 then perform app.fail('invalid_quantity'); end if;
  if p_needed_by is null or p_needed_by < (now() at time zone 'Asia/Dhaka')::date then perform app.fail('invalid_date'); end if;
  if not exists (select 1 from public.build_items where key = p_item and active and category not in ('labour','fee')) then
    perform app.fail('item_required');
  end if;
  if p_stage is not null and not exists (select 1 from public.build_stages where id = p_stage and project_id = p_project) then
    perform app.fail('stage_required');
  end if;
  insert into public.build_requests (project_id, item_key, quantity, stage_id, needed_by, note, request_key, requested_by)
  values (p_project, p_item, p_quantity, p_stage, p_needed_by, trim(coalesce(p_note, '')), p_request_key, auth.uid())
  returning id, ref_no into v_id, v_ref;
  perform app.notify_admins('build_request', v_ref || ': কেনার অনুমোদন চাওয়া হয়েছে', v_ref || ': a purchase needs approval',
    '/construction/' || p_project || '?tab=requests');
  return v_id;
end $$;

-- Locks a request and its project, so nothing else can change them at the same time.
create function app.lock_request(p_id uuid) returns public.build_requests
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_requests;
begin
  perform app.require_user();
  select * into v from public.build_requests where id = p_id;
  if v.id is null or not app.can_edit_build(v.project_id) then perform app.fail('not_found'); end if;
  perform app.lock_build(v.project_id);
  select * into v from public.build_requests where id = p_id for update;
  return v;
end $$;

-- A new price from the same supplier replaces the old one until the decision. The audit log keeps both.
create function public.add_build_quote(p_request uuid, p_supplier uuid, p_unit_price numeric, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_requests := app.lock_request(p_request);
begin
  if not app.build_can(v.project_id, 'money') then perform app.fail('access_denied'); end if;
  if v.status <> 'requested' then perform app.fail('request_decided'); end if;
  if p_unit_price is null or p_unit_price <= 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 1e10 then perform app.fail('invalid_amount'); end if;
  if not exists (select 1 from public.suppliers where id = p_supplier and active) then perform app.fail('supplier_required'); end if;
  insert into public.build_quotes (request_id, supplier_id, unit_price, note, created_by)
  values (p_request, p_supplier, p_unit_price, trim(coalesce(p_note, '')), auth.uid())
  on conflict (request_id, supplier_id) do update set unit_price = excluded.unit_price, note = excluded.note, created_by = excluded.created_by;
end $$;

-- Nobody can approve their own request. Choosing a price that is not the lowest needs a reason.
create function public.decide_build_request(p_id uuid, p_approve boolean, p_quote uuid, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.build_requests := app.lock_request(p_id); v_price numeric; v_note text := trim(coalesce(p_note, ''));
begin
  if p_approve is null then perform app.fail('invalid_value'); end if;
  if v.status <> 'requested' then perform app.fail('request_decided'); end if;
  if v.requested_by = v_me then perform app.fail('own_request'); end if;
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

create function app.request_bought(p_request uuid) returns numeric
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(sum(quantity), 0) from public.build_costs where request_id = p_request
$$;

create function public.cancel_build_request(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_requests := app.lock_request(p_id);
begin
  if not app.is_admin() and v.requested_by <> auth.uid() then perform app.fail('access_denied'); end if;
  if v.status not in ('requested','approved') or app.request_bought(p_id) > 0 then perform app.fail('request_decided'); end if;
  update public.build_requests set status = 'cancelled' where id = p_id;
end $$;

-- Buys all or part of an approved request, at the approved price and from the approved supplier.
create function public.buy_build_request(p_id uuid, p_day date, p_quantity numeric, p_invoice text, p_note text,
  p_paid_now numeric, p_paid_by text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_requests := app.lock_request(p_id); v_plan public.build_plans; q public.build_quotes; v_id uuid;
begin
  if not app.build_can(v.project_id, 'money') then perform app.fail('access_denied'); end if;
  select id into v_id from public.build_costs where request_key = p_request_key and request_id = p_id;
  if v_id is not null then return v_id; end if;
  if v.status <> 'approved' then perform app.fail('request_not_approved'); end if;
  select * into v_plan from public.build_plans where project_id = v.project_id;
  perform app.check_build_day(v_plan, p_day);
  if p_day < (v.decided_at at time zone 'Asia/Dhaka')::date then perform app.fail('request_not_approved'); end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity, 3) then perform app.fail('invalid_quantity'); end if;
  if app.request_bought(p_id) + p_quantity > v.quantity then perform app.fail('request_quantity'); end if;
  if (select category from public.build_items where key = v.item_key) = 'equipment' then
    perform app.check_build_work(v_plan, v.stage_id, p_day);
  end if;
  select * into q from public.build_quotes where id = v.quote_id;
  insert into public.build_costs (project_id, day, item_key, stage_id, supplier_id, quantity, unit_price, invoice_no, note, request_key, created_by, request_id)
  values (v.project_id, p_day, v.item_key, v.stage_id, q.supplier_id, p_quantity, q.unit_price, trim(coalesce(p_invoice, '')),
          trim(coalesce(p_note, '')), p_request_key, auth.uid(), p_id) returning id into v_id;
  if coalesce(p_paid_now, 0) <> 0 then
    perform public.add_supplier_payment(v.project_id, q.supplier_id, p_day, p_paid_now, p_paid_by, '', trim(coalesce(p_invoice, '')), p_request_key);
  end if;
  return v_id;
end $$;

-- How much of a contract has been approved so far.
create function app.contract_done(p_contract uuid) returns numeric
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(max(certified_pct), 0) from public.build_bills where contract_id = p_contract and status = 'approved'
$$;

create function public.add_build_contract(p_project uuid, p_supplier uuid, p_stage uuid, p_title_bn text, p_title_en text,
  p_amount numeric, p_retention numeric) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v_id uuid;
begin
  perform app.lock_build(p_project);
  if length(trim(coalesce(p_title_bn, ''))) < 2 or length(trim(coalesce(p_title_en, ''))) < 2 then perform app.fail('name_required'); end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 1e12 then perform app.fail('invalid_amount'); end if;
  if p_retention is null or p_retention not between 0 and 20 or p_retention <> round(p_retention, 2) then perform app.fail('invalid_percent'); end if;
  if not exists (select 1 from public.suppliers where id = p_supplier and active) then perform app.fail('supplier_required'); end if;
  if not exists (select 1 from public.build_stages where id = p_stage and project_id = p_project) then perform app.fail('stage_required'); end if;
  insert into public.build_contracts (project_id, supplier_id, stage_id, title_bn, title_en, amount, retention_pct, created_by)
  values (p_project, p_supplier, p_stage, trim(p_title_bn), trim(p_title_en), p_amount, p_retention, v_me) returning id into v_id;
  return v_id;
end $$;

create function public.submit_build_bill(p_contract uuid, p_day date, p_claimed numeric, p_note text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare c public.build_contracts; v_plan public.build_plans; v_id uuid; v_ref text;
begin
  perform app.require_user();
  select * into c from public.build_contracts where id = p_contract;
  if c.id is null or not app.can_edit_build(c.project_id) then perform app.fail('not_found'); end if;
  v_plan := app.lock_build(c.project_id);
  select id into v_id from public.build_bills where request_key = p_request_key and contract_id = p_contract;
  if v_id is not null then return v_id; end if;
  perform app.check_build_day(v_plan, p_day);
  perform app.check_build_work(v_plan, c.stage_id, p_day);
  if exists (select 1 from public.build_bills where contract_id = p_contract and status in ('submitted','certified')) then perform app.fail('bill_open'); end if;
  if p_claimed is null or p_claimed <> round(p_claimed, 2) or p_claimed > 100 or p_claimed <= app.contract_done(p_contract) then
    perform app.fail('bill_percent');
  end if;
  insert into public.build_bills (contract_id, project_id, day, claimed_pct, note, submitted_by, request_key)
  values (p_contract, c.project_id, p_day, p_claimed, trim(coalesce(p_note, '')), auth.uid(), p_request_key) returning id, ref_no into v_id, v_ref;
  perform app.notify_admins('build_bill', v_ref || ': ঠিকাদারের বিল জমা হয়েছে', v_ref || ': a contractor’s bill was submitted',
    '/construction/' || c.project_id || '?tab=bills');
  perform app.notify(t.user_id, 'build_bill', v_ref || ': কাজ মেপে বিল যাচাই করুন', v_ref || ': check this bill against the work',
    '/construction/' || c.project_id || '?tab=bills')
  from public.build_team t where t.project_id = c.project_id and t.duty in ('manager','engineer') and t.user_id <> auth.uid();
  return v_id;
end $$;

create function app.lock_bill(p_id uuid) returns public.build_bills
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_bills;
begin
  perform app.require_user();
  select * into v from public.build_bills where id = p_id;
  if v.id is null or not app.can_edit_build(v.project_id) then perform app.fail('not_found'); end if;
  perform app.lock_build(v.project_id);
  select * into v from public.build_bills where id = p_id for update;
  return v;
end $$;

-- An engineer confirms how much is really done. It can be less than the claim, but never more.
create function public.certify_build_bill(p_id uuid, p_percent numeric, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_bills := app.lock_bill(p_id); v_note text := trim(coalesce(p_note, ''));
begin
  if not app.build_can(v.project_id, 'certify') then perform app.fail('access_denied'); end if;
  if v.status <> 'submitted' then perform app.fail('bill_wrong_step'); end if;
  if v.submitted_by = auth.uid() then perform app.fail('own_bill'); end if;
  if p_percent is null or p_percent <> round(p_percent, 2) or p_percent > v.claimed_pct or p_percent <= app.contract_done(v.contract_id) then
    perform app.fail('bill_percent');
  end if;
  if p_percent < v.claimed_pct and length(v_note) < 3 then perform app.fail('reason_required'); end if;
  update public.build_bills set status = 'certified', certified_pct = p_percent, certified_by = auth.uid(), certify_note = v_note where id = p_id;
  perform app.notify_admins('build_bill', v.ref_no || ': বিল অনুমোদনের অপেক্ষায়', v.ref_no || ': a bill needs approval',
    '/construction/' || v.project_id || '?tab=bills');
end $$;

-- An admin who did not submit or certify the bill decides. Approving it adds the cost, so the
-- contractor's account and every report include it.
create function public.decide_build_bill(p_id uuid, p_approve boolean, p_note text) returns void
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
    if v_me in (v.submitted_by, v.certified_by) then perform app.fail('own_bill'); end if;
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

-- Undoes the newest approved bill of a contract, together with its cost.
create function public.reverse_build_bill(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.build_bills := app.lock_bill(p_id); v_plan public.build_plans;
        v_today date := (now() at time zone 'Asia/Dhaka')::date; v_reason text := trim(coalesce(p_reason, ''));
begin
  if length(v_reason) not between 3 and 500 then perform app.fail('reason_required'); end if;
  if v.status <> 'approved' or v.certified_pct <> app.contract_done(v.contract_id)
     or exists (select 1 from public.build_bills where contract_id = v.contract_id and status in ('submitted','certified'))
     or (select released_at from public.build_contracts where id = v.contract_id) is not null then
    perform app.fail('bill_wrong_step');
  end if;
  select * into v_plan from public.build_plans where project_id = v.project_id;
  perform app.check_build_day(v_plan, v_today);
  insert into public.build_costs (project_id, day, item_key, stage_id, supplier_id, quantity, unit_price, invoice_no, note, reverses, request_key, created_by, bill_id)
  select project_id, v_today, item_key, stage_id, supplier_id, -quantity, unit_price, invoice_no, v_reason, id, gen_random_uuid(), v_me, p_id
  from public.build_costs where bill_id = p_id and reverses is null;
  update public.build_bills set status = 'reversed', decision_note = v_reason where id = p_id;
end $$;

-- Allows the kept-back money to be paid, once the whole contract is done and approved.
create function public.release_retention(p_contract uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); c public.build_contracts;
begin
  select * into c from public.build_contracts where id = p_contract;
  if c.id is null then perform app.fail('not_found'); end if;
  perform app.lock_build(c.project_id);
  select * into c from public.build_contracts where id = p_contract for update;
  if c.released_at is not null then perform app.fail('append_only'); end if;
  if app.contract_done(p_contract) < 100
     or exists (select 1 from public.build_bills where contract_id = p_contract and status in ('submitted','certified')) then
    perform app.fail('contract_not_done');
  end if;
  update public.build_contracts set released_at = now(), released_by = v_me where id = p_contract;
end $$;

create function app.retention_held(p_project uuid, p_supplier uuid) returns numeric
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(sum(b.retention), 0) from public.build_bills b join public.build_contracts c on c.id = b.contract_id
  where c.project_id = p_project and (p_supplier is null or c.supplier_id = p_supplier) and c.released_at is null and b.status = 'approved'
$$;

-- A payment can never use the kept-back money before it is released.
create function app.check_supplier_payment() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_held numeric := app.retention_held(new.project_id, new.supplier_id);
begin
  if new.amount > 0 and v_held > 0 and
     (select coalesce(sum(amount), 0) from public.build_costs where project_id = new.project_id and supplier_id = new.supplier_id)
     - (select coalesce(sum(amount), 0) from public.supplier_payments where project_id = new.project_id and supplier_id = new.supplier_id)
     - new.amount < v_held then
    perform app.fail('retention_held');
  end if;
  return new;
end $$;
create trigger b_check_payment before insert on public.supplier_payments for each row execute function app.check_supplier_payment();

-- Reading -------------------------------------------------------------------------------------------------------

-- The projects this user works on, and what they can do there. The budget and purchase limit are only for people who can see money.
create function public.my_builds() returns jsonb
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce(jsonb_agg(
    to_jsonb(p) - 'budget' - 'approval_limit' - 'created_by' - 'created_at' - 'updated_at'
    || case when app.build_can(p.project_id, 'money')
            then jsonb_build_object('budget', p.budget, 'approval_limit', p.approval_limit)
            else '{"budget":{},"approval_limit":null}'::jsonb end
    || jsonb_build_object('money', app.build_can(p.project_id, 'money'), 'work', app.build_can(p.project_id, 'work'),
                          'certify', app.build_can(p.project_id, 'certify'))
    order by p.created_at), '[]')
  from public.build_plans p where app.can_edit_build(p.project_id)
$$;

-- The full report is now internal. Everyone else gets it without the money they may not see.
alter function public.build_report(uuid, date, date) set schema app;
alter function app.build_report(uuid, date, date) rename to full_build_report;
create function public.build_report(p_project uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare r jsonb := app.full_build_report(p_project, p_from, p_to);
begin
  if app.build_can(p_project, 'money') then
    return r || jsonb_build_object('money', true, 'retention', app.retention_held(p_project, null));
  end if;
  return jsonb_build_object(
    'from', r -> 'from', 'to', r -> 'to', 'money', false, 'retention', 0, 'diary', r -> 'diary',
    'categories', '[]'::jsonb, 'suppliers', '[]'::jsonb, 'months', '[]'::jsonb,
    'totals', (r -> 'totals') - 'spent' - 'spent_all' - 'paid' - 'paid_all',
    'items', coalesce((select jsonb_agg(i - 'cost' - 'cost_all') from jsonb_array_elements(r -> 'items') i where i ->> 'category' = 'material'), '[]'),
    'stages', coalesce((select jsonb_agg(s - 'spent' - 'spent_all') from jsonb_array_elements(r -> 'stages') s), '[]'));
end $$;

alter function public.build_entries(uuid, date, date) set schema app;
alter function app.build_entries(uuid, date, date) rename to full_build_entries;
create function public.build_entries(p_project uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare r jsonb := app.full_build_entries(p_project, p_from, p_to);
begin
  if app.build_can(p_project, 'money') then return r; end if;
  return r || '{"costs":[],"payments":[]}'::jsonb;
end $$;

create function app.person(p_user uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select jsonb_build_object('id', id, 'name', full_name, 'name_en', coalesce(nullif(full_name_en, ''), full_name)) from public.profiles where id = p_user
$$;

-- Requests with their quotes. Only people who can see money get the prices.
create function public.list_build_requests(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_money boolean := app.build_can(p_project, 'money');
begin
  perform app.require_user();
  if not app.can_edit_build(p_project) then perform app.fail('access_denied'); end if;
  return coalesce((select jsonb_agg(to_jsonb(r) - 'request_key' || jsonb_build_object(
      'bought', app.request_bought(r.id), 'requester', app.person(r.requested_by), 'decider', app.person(r.decided_by),
      'quotes', case when v_money then coalesce((select jsonb_agg(to_jsonb(q) order by q.unit_price, q.created_at)
                                                 from public.build_quotes q where q.request_id = r.id), '[]') else '[]' end)
    order by (r.status = 'requested') desc, r.created_at desc)
    from public.build_requests r where r.project_id = p_project), '[]');
end $$;

-- Contracts with their bills. Engineers see the percentages they certify, but not the amounts.
create function public.list_build_contracts(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_hide text[] := case when app.build_can(p_project, 'money') then '{}'::text[] else array['amount','gross','retention'] end;
begin
  perform app.require_user();
  if not app.can_edit_build(p_project) then perform app.fail('access_denied'); end if;
  return coalesce((select jsonb_agg((to_jsonb(c) - v_hide) || jsonb_build_object(
      'done', app.contract_done(c.id),
      'bills', coalesce((select jsonb_agg((to_jsonb(b) - 'request_key' - v_hide) || jsonb_build_object(
                  'submitter', app.person(b.submitted_by), 'certifier', app.person(b.certified_by), 'decider', app.person(b.decided_by))
                  order by b.created_at desc) from public.build_bills b where b.contract_id = c.id), '[]'))
    order by c.created_at desc) from public.build_contracts c where c.project_id = p_project), '[]');
end $$;

-- Flats, shops and parking ---------------------------------------------------------------------------------------

create table public.property_units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(trim(code)) between 1 and 40),
  project_id uuid references public.projects (id),
  kind text not null check (kind in ('flat','shop','parking')),
  name_bn text not null check (length(trim(name_bn)) between 2 and 160),
  name_en text not null check (length(trim(name_en)) between 2 and 160),
  floor integer check (floor between -5 and 100),
  area_sqft numeric(10,2) check (area_sqft > 0),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create sequence app.agreement_seq;
create table public.property_agreements (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'AGR-' || lpad(nextval('app.agreement_seq')::text, 5, '0'),
  unit_id uuid not null references public.property_units (id),
  user_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('sale','rent')),
  starts_on date not null,
  ends_on date,                                                     -- only for rent, and optional
  amount numeric(14,2) not null check (amount > 0),                 -- the sale price, or the monthly rent
  service_charge numeric(14,2) not null default 0 check (service_charge >= 0),   -- every month
  deposit numeric(14,2) not null default 0 check (deposit >= 0),    -- only for rent
  due_day integer not null default 10 check (due_day between 1 and 28),
  installments jsonb not null default '[]' check (jsonb_typeof(installments) = 'array'),   -- [{"due_on","amount"}], only for a sale
  status text not null default 'draft' check (status in ('draft','active','ended','cancelled')),
  lawyer_name text not null default '' check (length(lawyer_name) <= 160),
  lawyer_no text not null default '' check (length(lawyer_no) <= 80),
  legal_date date,
  activated_at timestamptz,
  activated_by uuid references public.profiles (id),
  ended_on date,
  end_reason text not null default '' check (length(end_reason) <= 500),
  revision integer not null default 1,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or (kind = 'rent' and ends_on >= starts_on)),
  check (kind = 'rent' or deposit = 0),
  check (kind = 'sale' or installments = '[]'),
  check (status in ('draft','cancelled') or (activated_at is not null and activated_by is not null)),
  check (kind = 'rent' or status not in ('active','ended') or (lawyer_name <> '' and lawyer_no <> '' and legal_date is not null))
);
-- A unit can have only one active agreement.
create unique index one_active_agreement on public.property_agreements (unit_id) where status = 'active';
create index on public.property_agreements (user_id);

-- Links each charge to its due. The key means the same month can never be charged twice.
create table public.property_charges (
  agreement_id uuid not null references public.property_agreements (id),
  kind text not null check (kind in ('installment','deposit','rent','service')),
  period date not null,      -- the first day of the month, or an instalment's due date
  due_id uuid not null unique references public.payment_dues (id),
  created_at timestamptz not null default now(),
  primary key (agreement_id, kind, period)
);
create trigger append_only before update or delete or truncate on public.property_charges
  for each statement execute function app.block_change();

create function public.save_property_unit(p_id uuid, p_code text, p_project uuid, p_kind text, p_name_bn text, p_name_en text,
  p_floor integer, p_area numeric) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v_id uuid := p_id;
begin
  if length(trim(coalesce(p_code, ''))) < 1 or length(trim(coalesce(p_name_bn, ''))) < 2 or length(trim(coalesce(p_name_en, ''))) < 2 then
    perform app.fail('name_required');
  end if;
  if v_id is null then
    insert into public.property_units (code, project_id, kind, name_bn, name_en, floor, area_sqft, created_by)
    values (trim(p_code), p_project, p_kind, trim(p_name_bn), trim(p_name_en), p_floor, p_area, v_me) returning id into v_id;
  else
    -- A signed agreement describes this unit, so it must stay the same.
    if exists (select 1 from public.property_agreements where unit_id = v_id and status <> 'draft') then perform app.fail('unit_in_use'); end if;
    update public.property_units set code = trim(p_code), project_id = p_project, kind = p_kind, name_bn = trim(p_name_bn),
      name_en = trim(p_name_en), floor = p_floor, area_sqft = p_area where id = v_id;
    if not found then perform app.fail('not_found'); end if;
  end if;
  return v_id;
end $$;

-- Only a draft can be changed.
create function public.save_property_agreement(p_id uuid, p_revision integer, p_doc jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); r public.property_agreements; v public.property_agreements; v_id uuid := p_id;
begin
  if jsonb_typeof(p_doc) is distinct from 'object' then perform app.fail('invalid_value'); end if;
  r := jsonb_populate_record(null::public.property_agreements, p_doc);
  r.installments := coalesce(r.installments, '[]');
  r.deposit := coalesce(r.deposit, 0);
  r.service_charge := coalesce(r.service_charge, 0);
  if not exists (select 1 from public.property_units where id = r.unit_id) then perform app.fail('unit_required'); end if;
  if not exists (select 1 from public.profiles where id = r.user_id and active and app.is_customer_role(role)) then perform app.fail('customer_required'); end if;
  if r.starts_on is null or r.ends_on < r.starts_on then perform app.fail('invalid_date'); end if;
  if r.amount is null or r.amount <= 0 or r.service_charge < 0 or r.deposit < 0 then perform app.fail('invalid_amount'); end if;
  if r.kind = 'sale' then
    if jsonb_typeof(r.installments) <> 'array' or jsonb_array_length(r.installments) not between 1 and 240
       or exists (select 1 from jsonb_to_recordset(r.installments) as x(due_on date, amount numeric)
                  where x.due_on is null or x.due_on < r.starts_on or x.amount is null or x.amount <= 0 or x.amount <> round(x.amount, 2))
       or (select count(*) <> count(distinct x.due_on) from jsonb_to_recordset(r.installments) as x(due_on date, amount numeric))
       or (select sum(x.amount) from jsonb_to_recordset(r.installments) as x(due_on date, amount numeric)) <> r.amount then
      perform app.fail('installments_wrong');
    end if;
  elsif r.installments <> '[]' then
    perform app.fail('installments_wrong');
  end if;
  if v_id is null then
    insert into public.property_agreements (unit_id, user_id, kind, starts_on, ends_on, amount, service_charge, deposit, due_day, installments, created_by)
    values (r.unit_id, r.user_id, r.kind, r.starts_on, r.ends_on, r.amount, r.service_charge, r.deposit, coalesce(r.due_day, 10), r.installments, v_me)
    returning id into v_id;
    return v_id;
  end if;
  select * into v from public.property_agreements where id = v_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.status <> 'draft' then perform app.fail('agreement_locked'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  -- A signed copy belongs to the terms that were signed, so different terms need a new agreement.
  if exists (select 1 from public.files where kind = 'agreement' and ref_id = v_id) then perform app.fail('agreement_signed'); end if;
  update public.property_agreements set unit_id = r.unit_id, user_id = r.user_id, kind = r.kind, starts_on = r.starts_on, ends_on = r.ends_on,
    amount = r.amount, service_charge = r.service_charge, deposit = r.deposit, due_day = coalesce(r.due_day, 10),
    installments = r.installments, revision = revision + 1 where id = v_id;
  return v_id;
end $$;

create function app.add_charge(p_agreement public.property_agreements, p_kind text, p_period date, p_due date, p_amount numeric,
  p_bn text, p_en text) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_due uuid; v_unit public.property_units;
begin
  if p_amount <= 0 or exists (select 1 from public.property_charges where agreement_id = p_agreement.id and kind = p_kind and period = p_period) then
    return 0;
  end if;
  select * into v_unit from public.property_units where id = p_agreement.unit_id;
  insert into public.payment_dues (user_id, module, label_bn, label_en, amount, project_id, due_date)
  values (p_agreement.user_id, 'property', p_bn || ': ' || v_unit.name_bn || ' (' || p_agreement.ref_no || ')',
          p_en || ': ' || v_unit.name_en || ' (' || p_agreement.ref_no || ')', p_amount, v_unit.project_id, p_due)
  returning id into v_due;
  insert into public.property_charges (agreement_id, kind, period, due_id) values (p_agreement.id, p_kind, p_period, v_due);
  return 1;
end $$;

-- Adds the rent and service charge for each month that has started or starts within 7 days. It begins
-- with the month the agreement became active, so older months are never charged by mistake.
-- The first and last months are charged by the day if the agreement does not cover the whole month.
create function app.add_monthly_charges(p_agreement public.property_agreements) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  m date := date_trunc('month', greatest(p_agreement.starts_on, (p_agreement.activated_at at time zone 'Asia/Dhaka')::date))::date;
  v_stop date := coalesce(p_agreement.ended_on, p_agreement.ends_on);
  v_days integer; v_share numeric; v_due date; v_name text; n integer := 0;
begin
  while m <= app.today() + 7 and (v_stop is null or m <= v_stop) loop
    v_days := ((m + interval '1 month')::date - m);
    v_share := (least((m + interval '1 month')::date - 1, coalesce(v_stop, 'infinity'::date)) - greatest(m, p_agreement.starts_on) + 1)::numeric / v_days;
    v_due := greatest(m + p_agreement.due_day - 1, p_agreement.starts_on, (p_agreement.activated_at at time zone 'Asia/Dhaka')::date);
    v_name := to_char(m, 'MM/YYYY');
    if p_agreement.kind = 'rent' then
      n := n + app.add_charge(p_agreement, 'rent', m, v_due, round(p_agreement.amount * v_share, 2), 'ভাড়া ' || v_name, 'Rent ' || v_name);
    end if;
    n := n + app.add_charge(p_agreement, 'service', m, v_due, round(p_agreement.service_charge * v_share, 2),
      'সার্ভিস চার্জ ' || v_name, 'Service charge ' || v_name);
    m := (m + interval '1 month')::date;
  end loop;
  return n;
end $$;

-- Makes a signed agreement active and adds its charges.
create function public.activate_agreement(p_id uuid, p_revision integer, p_lawyer text, p_lawyer_no text, p_legal_date date) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.property_agreements; x record; n integer := 0;
begin
  select * into v from public.property_agreements where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.status <> 'draft' then perform app.fail('agreement_locked'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if not exists (select 1 from public.profiles where id = v.user_id and active and app.is_customer_role(role)
                 and phone_verified_at is not null and nid_verified_at is not null) then
    perform app.fail('identity_required');
  end if;
  if not app.has_consent(v.user_id) then perform app.fail('consent_required'); end if;
  if not exists (select 1 from public.files where kind = 'agreement' and ref_id = p_id) then perform app.fail('agreement_file_missing'); end if;
  if v.kind = 'sale' then
    -- The same rules as selling land and shares.
    if exists (select 1 from app.current_legal() l where l.is_placeholder) then perform app.fail('legal_text_not_ready'); end if;
    if length(trim(coalesce(p_lawyer, ''))) < 3 or length(trim(coalesce(p_lawyer_no, ''))) < 2 or p_legal_date is null
       or p_legal_date > app.today() then
      perform app.fail('lawyer_required');
    end if;
  end if;
  -- Locking the unit means two agreements for it cannot become active at the same moment.
  perform 1 from public.property_units where id = v.unit_id for update;
  if exists (select 1 from public.property_agreements where unit_id = v.unit_id and status = 'active') then perform app.fail('unit_taken'); end if;
  update public.property_agreements set status = 'active', activated_at = now(), activated_by = v_me, revision = revision + 1,
    lawyer_name = trim(coalesce(p_lawyer, '')), lawyer_no = trim(coalesce(p_lawyer_no, '')), legal_date = p_legal_date
  where id = p_id returning * into v;
  for x in select y.due_on, y.amount from jsonb_to_recordset(v.installments) as y(due_on date, amount numeric) order by y.due_on loop
    n := n + 1;
    perform app.add_charge(v, 'installment', x.due_on, x.due_on, x.amount, 'কিস্তি ' || n, 'Instalment ' || n);
  end loop;
  perform app.add_charge(v, 'deposit', v.starts_on, greatest(v.starts_on, app.today()), v.deposit, 'জামানত', 'Deposit');
  perform app.add_monthly_charges(v);
  perform app.notify(v.user_id, 'agreement_active', v.ref_no || ': চুক্তি চালু হয়েছে', v.ref_no || ': your agreement is active', '/property');
end $$;

-- Ends a rent agreement, or cancels a draft. A sale can be cancelled only after all its money is
-- refunded and its unpaid charges are waived.
create function public.end_agreement(p_id uuid, p_day date, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.property_agreements; v_reason text := trim(coalesce(p_reason, ''));
begin
  perform app.require_admin();
  if length(v_reason) not between 3 and 500 then perform app.fail('reason_required'); end if;
  select * into v from public.property_agreements where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.status = 'draft' then
    update public.property_agreements set status = 'cancelled', end_reason = v_reason, revision = revision + 1 where id = p_id;
    return;
  end if;
  if v.status <> 'active' then perform app.fail('agreement_locked'); end if;
  if p_day is null or p_day < v.starts_on or p_day > app.today() then perform app.fail('invalid_date'); end if;
  if v.kind = 'sale' then
    -- Locking the dues stops a payment being added while they are checked.
    perform 1 from public.payment_dues d join public.property_charges c on c.due_id = d.id where c.agreement_id = p_id for update of d;
    if exists (select 1 from public.property_charges c join public.payment_dues d on d.id = c.due_id
               where c.agreement_id = p_id and (d.waived_reason is null or app.net_paid(d.id) <> 0 or app.pending_amount(d.id) > 0)) then
      perform app.fail('agreement_has_money');
    end if;
  end if;
  update public.property_agreements set status = case when kind = 'sale' then 'cancelled' else 'ended' end,
    ended_on = p_day, end_reason = v_reason, revision = revision + 1 where id = p_id returning * into v;
  -- If the daily job has not run for a while, the rent up to the last day is still owed.
  if v.kind = 'rent' then perform app.add_monthly_charges(v); end if;
  perform app.notify(v.user_id, 'agreement_ended', v.ref_no || ': চুক্তি শেষ হয়েছে', v.ref_no || ': your agreement has ended', '/property');
end $$;

-- Run every day by the server. Running it again never charges a month twice.
create function public.run_property_jobs() returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.property_agreements; n integer := 0;
begin
  for v in select * from public.property_agreements where status = 'active' for update loop
    n := n + app.add_monthly_charges(v);
  end loop;
  return n;
end $$;

-- One summary for the admin's dashboard.
create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_month date := date_trunc('month', app.today())::date;
begin
  perform app.require_admin();
  return jsonb_build_object(
    'running', (select count(*) from public.build_plans where status = 'running'),
    'finished', (select count(*) from public.build_plans where status = 'finished'),
    'spent', (select coalesce(sum(amount), 0) from public.build_costs),
    'spent_month', (select coalesce(sum(amount), 0) from public.build_costs where day >= v_month),
    'owed', (select coalesce(sum(greatest(x.b, 0)), 0) from (
      select sum(a) as b from (
        select project_id, supplier_id, amount as a from public.build_costs where supplier_id is not null
        union all select project_id, supplier_id, -amount from public.supplier_payments) y group by project_id, supplier_id) x),
    'requests', (select count(*) from public.build_requests where status = 'requested'),
    'bills', (select count(*) from public.build_bills where status in ('submitted','certified')),
    'request_project', (select project_id from public.build_requests where status = 'requested' order by created_at limit 1),
    'bill_project', (select project_id from public.build_bills where status in ('submitted','certified') order by created_at limit 1),
    'units', (select count(*) from public.property_units),
    'units_free', (select count(*) from public.property_units u
                   where not exists (select 1 from public.property_agreements a where a.unit_id = u.id and a.status = 'active')),
    'rented', (select count(*) from public.property_agreements where status = 'active' and kind = 'rent'),
    'sold', (select count(*) from public.property_agreements where status = 'active' and kind = 'sale'),
    'property_owed', (select coalesce(sum(greatest(d.amount - app.net_paid(d.id), 0)), 0) from public.payment_dues d
                      where d.module = 'property' and d.waived_reason is null and d.due_date <= app.today()));
end $$;

-- Every customer can have a flat, so everyone gets this part. Settings for one person still win.
update public.role_defaults set modules = modules || array['property']
 where role not in ('super_admin','staff') and not 'property' = any (modules);

-- Files -------------------------------------------------------------------------------------------------------------

alter table public.files drop constraint files_kind_check;
alter table public.files add constraint files_kind_check check (kind in
  ('application_doc','site_photo','nid','receipt','project_photo','soil_report','offer_photo','offer_legal','build_photo','build_receipt',
   'bill_doc','agreement'));

create or replace function app.build_file_project(p_kind text, p_ref uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case p_kind when 'build_photo' then (select project_id from public.build_diary where id = p_ref)
                     when 'build_receipt' then (select project_id from public.build_costs where id = p_ref)
                     when 'bill_doc' then (select project_id from public.build_bills where id = p_ref) end
$$;

-- Receipts and bill files show money, so engineers and site staff cannot open receipts. Anyone on
-- the project can add or open a bill's file, because engineers need it to certify the work.
create function app.can_use_build_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce(case p_kind when 'build_receipt' then app.build_can(app.build_file_project(p_kind, p_ref), 'money')
                              else app.can_edit_build(app.build_file_project(p_kind, p_ref)) end, false)
         and app.build_file_project(p_kind, p_ref) is not null
$$;

create or replace function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case
    when p_kind in ('build_photo','build_receipt') then app.can_use_build_file(p_kind, p_ref)
      and (select count(*) from public.files f where f.kind = p_kind and f.ref_id = p_ref) < 10
    -- A file added after the bill is certified would not have been checked.
    when p_kind = 'bill_doc' then app.can_use_build_file(p_kind, p_ref)
      and exists (select 1 from public.build_bills where id = p_ref and status = 'submitted')
      and (select count(*) from public.files f where f.kind = p_kind and f.ref_id = p_ref) < 10
    when p_kind = 'agreement' then app.is_admin()
      and exists (select 1 from public.property_agreements where id = p_ref and status = 'draft')
      and (select count(*) from public.files f where f.kind = p_kind and f.ref_id = p_ref) < 10
    else app.can_add_earlier_file(p_kind, p_ref) end
$$;

create or replace function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case
    when p_kind in ('build_photo','build_receipt','bill_doc') then app.can_use_build_file(p_kind, p_ref)
    when p_kind = 'agreement' then app.is_admin() or exists (select 1 from public.property_agreements
      where id = p_ref and status <> 'draft' and user_id = auth.uid() and app.role() is not null)
    else app.can_read_earlier_file(p_kind, p_ref) end
$$;

-- Access ------------------------------------------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['build_requests','build_quotes','build_contracts','build_bills','property_units','property_agreements','property_charges'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit()', t);
    if t <> 'property_charges' then
      execute format('create trigger touch before update on public.%I for each row execute function app.touch()', t);
    end if;
  end loop;
end $$;
-- Requests, quotes, contracts and bills are read only through the functions above, which hide the money.
grant select on public.property_units, public.property_agreements, public.property_charges to authenticated;
create policy read on public.property_agreements for select to authenticated using (
  app.is_admin() or (user_id = auth.uid() and status <> 'draft' and app.role() is not null));
create policy read on public.property_units for select to authenticated using (
  app.is_admin() or exists (select 1 from public.property_agreements a where a.unit_id = property_units.id));
create policy read on public.property_charges for select to authenticated using (
  app.is_admin() or exists (select 1 from public.property_agreements a where a.id = property_charges.agreement_id));
revoke all on sequence app.build_request_seq, app.build_contract_seq, app.build_bill_seq, app.agreement_seq from public, anon, authenticated;

revoke all on function
  app.build_can(uuid, text), app.check_money_right(), app.check_work_right(), app.check_build_cost(), app.lock_request(uuid),
  app.request_bought(uuid), app.contract_done(uuid), app.lock_bill(uuid), app.retention_held(uuid, uuid), app.check_supplier_payment(),
  app.full_build_report(uuid, date, date), app.full_build_entries(uuid, date, date), app.person(uuid),
  app.add_charge(public.property_agreements, text, date, date, numeric, text, text), app.add_monthly_charges(public.property_agreements),
  app.can_use_build_file(text, uuid),
  public.set_build_duties(uuid, jsonb), public.set_build_limit(uuid, numeric),
  public.add_build_request(uuid, text, numeric, uuid, date, text, uuid), public.add_build_quote(uuid, uuid, numeric, text),
  public.decide_build_request(uuid, boolean, uuid, text), public.cancel_build_request(uuid),
  public.buy_build_request(uuid, date, numeric, text, text, numeric, text, uuid),
  public.add_build_contract(uuid, uuid, uuid, text, text, numeric, numeric),
  public.submit_build_bill(uuid, date, numeric, text, uuid), public.certify_build_bill(uuid, numeric, text),
  public.decide_build_bill(uuid, boolean, text), public.reverse_build_bill(uuid, text), public.release_retention(uuid),
  public.my_builds(), public.build_report(uuid, date, date), public.build_entries(uuid, date, date),
  public.list_build_requests(uuid), public.list_build_contracts(uuid),
  public.save_property_unit(uuid, text, uuid, text, text, text, integer, numeric),
  public.save_property_agreement(uuid, integer, jsonb), public.activate_agreement(uuid, integer, text, text, date),
  public.end_agreement(uuid, date, text), public.run_property_jobs(), public.admin_overview()
from public, anon, authenticated, service_role;
grant execute on function
  app.build_can(uuid, text),
  public.set_build_duties(uuid, jsonb), public.set_build_limit(uuid, numeric),
  public.add_build_request(uuid, text, numeric, uuid, date, text, uuid), public.add_build_quote(uuid, uuid, numeric, text),
  public.decide_build_request(uuid, boolean, uuid, text), public.cancel_build_request(uuid),
  public.buy_build_request(uuid, date, numeric, text, text, numeric, text, uuid),
  public.add_build_contract(uuid, uuid, uuid, text, text, numeric, numeric),
  public.submit_build_bill(uuid, date, numeric, text, uuid), public.certify_build_bill(uuid, numeric, text),
  public.decide_build_bill(uuid, boolean, text), public.reverse_build_bill(uuid, text), public.release_retention(uuid),
  public.my_builds(), public.build_report(uuid, date, date), public.build_entries(uuid, date, date),
  public.list_build_requests(uuid), public.list_build_contracts(uuid),
  public.save_property_unit(uuid, text, uuid, text, text, text, integer, numeric),
  public.save_property_agreement(uuid, integer, jsonb), public.activate_agreement(uuid, integer, text, text, date),
  public.end_agreement(uuid, date, text), public.admin_overview()
to authenticated;
grant execute on function public.run_property_jobs() to service_role;
