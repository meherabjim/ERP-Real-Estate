-- Phase 1 payments. They are used by every module.
--
-- payment_dues  what someone owes
-- payments      the ledger: one row per payment, and a separate row per refund
--
-- Status of a payment row:
--   awaiting_approval    above the user's limit, so an admin must approve it first
--   pending_verification cash: waiting for a receipt check. online: waiting for the gateway
--   paid                 online payment confirmed by the gateway
--   verified             cash confirmed with a receipt number
--   rejected             refused, cancelled or failed
--   refunded             used only on refund rows
--
-- Card and wallet numbers are never stored.

create table public.payment_dues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  item_key text references public.payment_items (key),
  module text not null check (module in ('land','investment','construction','property')),
  label_bn text not null,
  label_en text not null,
  amount numeric(14,2) not null check (amount > 0),   -- copied, so later price changes do not affect it
  required boolean not null default true,
  application_id uuid references public.land_applications (id),
  project_id uuid references public.projects (id),
  due_date date not null,
  waived_reason text,
  waived_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.payment_dues (user_id);
create unique index on public.payment_dues (application_id, item_key);

create sequence app.payment_seq;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'PAY-' || lpad(nextval('app.payment_seq')::text, 6, '0'),
  entry_type text not null default 'payment' check (entry_type in ('payment','refund')),
  refund_of uuid references public.payments (id),
  due_id uuid not null references public.payment_dues (id),
  payer_id uuid not null references public.profiles (id),
  method text not null check (method in ('online','cash')),
  amount numeric(14,2) not null check (amount > 0),
  status text not null check (status in ('awaiting_approval','pending_verification','paid','verified','rejected','refunded')),
  paid_on date not null,
  note text not null default '' check (length(note) <= 500),
  needed_approval boolean not null default false,
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  receipt_no text,
  settled_by uuid references public.profiles (id),  -- who verified the cash or recorded the refund
  settled_at timestamptz,
  reject_reason text,
  request_key uuid not null,     -- sending the same request twice creates only one payment
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (created_by, request_key),
  check ((entry_type = 'refund') = (refund_of is not null)),
  check ((entry_type = 'refund') = (status = 'refunded')),
  check (status <> 'paid' or method = 'online'),
  check (status <> 'verified' or (method = 'cash' and receipt_no is not null)),
  check (status <> 'rejected' or reject_reason is not null),
  check (not needed_approval or approved_by is not null or status in ('awaiting_approval','rejected'))
);
create unique index on public.payments (lower(receipt_no)) where receipt_no is not null;
create index on public.payments (payer_id);
create index on public.payments (due_id);
create index on public.payments (status);

-- One gateway attempt per payment. Not readable by clients.
create table app.gateway_sessions (
  tran_id text primary key,
  payment_id uuid not null unique references public.payments (id),
  gateway_url text,
  outcome text not null default 'open' check (outcome in ('open','paid','failed','review')),
  val_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- What the gateway told us. Card details are never kept.
create table public.gateway_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  tran_id text not null,
  payment_id uuid references public.payments (id),
  val_id text,
  outcome text not null check (outcome in ('paid','duplicate','failed','review','resolved')),
  detail text not null default ''
);
create trigger gateway_events_append_only before update or delete or truncate on public.gateway_events
  for each statement execute function app.block_change();

-- Payment rows are never deleted. Only the status fields can change, and only in allowed steps.
create function app.protect_payment() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if tg_op = 'DELETE' then perform app.fail('append_only'); end if;
  if (new.id, new.ref_no, new.entry_type, new.refund_of, new.due_id, new.payer_id, new.method, new.amount,
      new.paid_on, new.note, new.needed_approval, new.request_key, new.created_by, new.created_at)
     is distinct from
     (old.id, old.ref_no, old.entry_type, old.refund_of, old.due_id, old.payer_id, old.method, old.amount,
      old.paid_on, old.note, old.needed_approval, old.request_key, old.created_by, old.created_at) then
    perform app.fail('append_only');
  end if;
  if old.status not in ('awaiting_approval','pending_verification') then perform app.fail('payment_final'); end if;
  if (old.status, new.status) not in (
    ('awaiting_approval','pending_verification'), ('awaiting_approval','rejected'),
    ('pending_verification','paid'), ('pending_verification','verified'), ('pending_verification','rejected')) then
    perform app.fail('payment_bad_step');
  end if;
  return new;
end $$;
create trigger protect_payment before update or delete on public.payments
  for each row execute function app.protect_payment();

-- The amount, the owner and what it is for never change. A due can only be waived, once.
create function app.protect_due() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if tg_op = 'DELETE' or old.waived_reason is not null
     or (to_jsonb(new) - 'waived_reason' - 'waived_by') is distinct from (to_jsonb(old) - 'waived_reason' - 'waived_by') then
    perform app.fail('append_only');
  end if;
  return new;
end $$;
create trigger protect_due before update or delete on public.payment_dues
  for each row execute function app.protect_due();

-- Money received, less refunds. Pending money is never counted.
create function app.net_paid(p_due uuid) returns numeric
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(sum(case when status in ('paid','verified') then amount when status = 'refunded' then -amount else 0 end), 0)
  from public.payments where due_id = p_due
$$;

create function app.pending_amount(p_due uuid) returns numeric
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(sum(amount), 0) from public.payments
  where due_id = p_due and status in ('awaiting_approval','pending_verification')
$$;

create function app.has_unpaid_fees(p_application uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from public.payment_dues d
                 where d.application_id = p_application and d.required and d.waived_reason is null
                   and app.net_paid(d.id) < d.amount)
$$;

create function app.charge_fees(p_application uuid, p_stage text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_item public.payment_items; v_app public.land_applications; v_due uuid;
begin
  select * into v_app from public.land_applications where id = p_application;
  for v_item in select * from public.payment_items
                where active and module = 'land' and charge_on_stage = p_stage order by sort loop
    v_due := null;
    insert into public.payment_dues (user_id, item_key, module, label_bn, label_en, amount, required, application_id, due_date)
    values (v_app.owner_id, v_item.key, v_item.module, v_item.label_bn, v_item.label_en, v_item.amount, v_item.required,
            v_app.id, (now() at time zone 'Asia/Dhaka')::date + v_item.due_days)
    on conflict (application_id, item_key) do nothing returning id into v_due;
    if v_due is not null then
      perform app.notify(v_app.owner_id, 'payment_due', v_app.ref_no || ': ফি দিতে হবে, ' || v_item.label_bn,
        v_app.ref_no || ': payment due, ' || v_item.label_en, '/payments');
    end if;
  end loop;
end $$;

-- Who may verify cash: admins, and staff with both the permission and the queue.
create function app.can_verify_cash() returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.has_queue('payment_verification')
    and coalesce((select can_verify_cash from app.permissions(auth.uid())), false))
$$;

-- Starts a payment for one of your own dues. Every rule is checked here on the server.
-- For cash this is the request itself. For online, the next step is the gateway.
create function public.create_payment(p_due uuid, p_method text, p_amount numeric, p_paid_on date,
  p_note text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v_due public.payment_dues;
  v_perm record;
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_id uuid;
  v_total numeric;
  v_hold boolean;
begin
  if p_request_key is null then perform app.fail('invalid_value'); end if;
  -- Locking the due makes payments for it run one at a time, so it cannot be overpaid.
  select * into v_due from public.payment_dues where id = p_due for update;
  if v_due.id is null or v_due.user_id <> v_me then perform app.fail('not_found'); end if;
  select id into v_id from public.payments where created_by = v_me and request_key = p_request_key;
  if v_id is not null then return v_id; end if;

  select * into v_perm from app.permissions(v_me);
  if p_method = 'online' then
    if not v_perm.can_pay_online then perform app.fail('online_not_allowed'); end if;
    -- Investor payments are record-only until Phase 3.
    if v_due.module = 'investment' and coalesce(app.setting('investor_online_payments'), 'false'::jsonb) <> 'true'::jsonb then
      perform app.fail('online_not_allowed');
    end if;
  elsif p_method = 'cash' then
    if not v_perm.can_pay_cash then perform app.fail('cash_not_allowed'); end if;
    if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 then perform app.fail('invalid_date'); end if;
  else
    perform app.fail('invalid_value');
  end if;
  if v_due.waived_reason is not null then perform app.fail('due_closed'); end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then perform app.fail('invalid_amount'); end if;
  if p_amount > v_due.amount - app.net_paid(p_due) - app.pending_amount(p_due) then perform app.fail('amount_too_high'); end if;
  if length(coalesce(p_note, '')) > 500 then perform app.fail('too_long'); end if;

  -- The limit applies to everything paid towards the due, so splitting a payment does not avoid it.
  -- Money already approved by an admin does not count again.
  select coalesce(sum(amount), 0) + p_amount into v_total from public.payments
  where due_id = p_due and entry_type = 'payment' and status <> 'rejected' and approved_by is null;
  v_hold := v_perm.approval_threshold is not null and v_total > v_perm.approval_threshold;

  insert into public.payments (due_id, payer_id, method, amount, status, paid_on, note, needed_approval, request_key, created_by)
  values (p_due, v_me, p_method, p_amount, case when v_hold then 'awaiting_approval' else 'pending_verification' end,
          case when p_method = 'cash' then p_paid_on else v_today end, trim(coalesce(p_note, '')), v_hold, p_request_key, v_me)
  returning id into v_id;

  if v_hold then
    perform app.notify_admins('payment_approval', 'পেমেন্ট অনুমোদনের অপেক্ষায়', 'A payment is waiting for approval', '/payments');
  elsif p_method = 'cash' then
    perform app.notify_cash_checkers(v_id);
  end if;
  return v_id;
end $$;

create function app.notify_cash_checkers(p_payment uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.notify(p.id, 'cash_pending', 'নগদ পেমেন্ট যাচাই করতে হবে', 'A cash payment needs verification', '/payments')
  from public.profiles p cross join lateral app.permissions(p.id) x
  where x.can_verify_cash and (p.role = 'super_admin' or (p.role = 'staff' and 'payment_verification' = any (p.queues)))
    and p.id <> (select payer_id from public.payments where id = p_payment)
$$;

create function public.approve_payment(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.payments;
begin
  select * into v from public.payments where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.status <> 'awaiting_approval' then perform app.fail('payment_bad_step'); end if;
  if v.payer_id = v_me then perform app.fail('own_payment'); end if;
  update public.payments set status = 'pending_verification', approved_by = v_me, approved_at = now() where id = p_id;
  perform app.notify(v.payer_id, 'payment_approved', v.ref_no || ': পেমেন্ট অনুমোদিত', v.ref_no || ': payment approved', '/payments');
  if v.method = 'cash' then perform app.notify_cash_checkers(p_id); end if;
end $$;

create function public.verify_cash_payment(p_id uuid, p_receipt_no text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v public.payments; v_receipt text := trim(coalesce(p_receipt_no, ''));
begin
  if not app.can_verify_cash() then perform app.fail('access_denied'); end if;
  select * into v from public.payments where id = p_id for update;
  if v.id is null or v.method <> 'cash' then perform app.fail('not_found'); end if;
  if v.status <> 'pending_verification' then perform app.fail('payment_bad_step'); end if;
  if v.payer_id = v_me then perform app.fail('own_payment'); end if;
  if length(v_receipt) not between 1 and 60 then perform app.fail('receipt_required'); end if;
  if exists (select 1 from public.payments where lower(receipt_no) = lower(v_receipt)) then perform app.fail('receipt_in_use'); end if;
  update public.payments set status = 'verified', receipt_no = v_receipt, settled_by = v_me, settled_at = now() where id = p_id;
  perform app.notify(v.payer_id, 'payment_verified', v.ref_no || ': নগদ পেমেন্ট যাচাই হয়েছে', v.ref_no || ': cash payment verified', '/payments');
end $$;

-- An admin can refuse any open payment, except an online one the payer may already be paying.
-- Cash checkers can refuse cash. Payers can cancel their own payment.
create function public.reject_payment(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v public.payments; v_reason text := trim(coalesce(p_reason, ''));
begin
  select * into v from public.payments where id = p_id for update;
  if v.id is null or not (v.payer_id = v_me or app.is_admin()
     or (v.method = 'cash' and v.status = 'pending_verification' and app.can_verify_cash())) then
    perform app.fail('not_found');
  end if;
  if v.status not in ('awaiting_approval','pending_verification') then perform app.fail('payment_final'); end if;
  if length(v_reason) < 3 then perform app.fail('reason_required'); end if;
  if length(v_reason) > 500 then perform app.fail('too_long'); end if;
  -- Give an open gateway page time to finish. If money still arrives later, it is flagged for review.
  if exists (select 1 from app.gateway_sessions where payment_id = p_id and outcome = 'open'
             and created_at > now() - interval '30 minutes') then
    perform app.fail('gateway_open');
  end if;
  update public.payments set status = 'rejected', reject_reason = v_reason, settled_by = v_me, settled_at = now() where id = p_id;
  if v.payer_id <> v_me then
    perform app.notify(v.payer_id, 'payment_rejected', v.ref_no || ': পেমেন্ট বাতিল হয়েছে', v.ref_no || ': payment rejected', '/payments');
  end if;
end $$;

-- Records a refund as a new ledger row. The original row never changes.
create function public.refund_payment(p_id uuid, p_amount numeric, p_reason text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_admin();
  v public.payments;
  v_id uuid;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if p_request_key is null then perform app.fail('invalid_value'); end if;
  select * into v from public.payments where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  select id into v_id from public.payments where created_by = v_me and request_key = p_request_key;
  if v_id is not null then return v_id; end if;
  if v.status not in ('paid','verified') then perform app.fail('payment_bad_step'); end if;
  if v.payer_id = v_me then perform app.fail('own_payment'); end if;
  if length(v_reason) < 3 then perform app.fail('reason_required'); end if;
  if length(v_reason) > 500 then perform app.fail('too_long'); end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2)
     or p_amount > v.amount - (select coalesce(sum(amount), 0) from public.payments where refund_of = p_id) then
    perform app.fail('amount_too_high');
  end if;
  insert into public.payments (entry_type, refund_of, due_id, payer_id, method, amount, status, paid_on, note,
                               settled_by, settled_at, request_key, created_by)
  values ('refund', p_id, v.due_id, v.payer_id, v.method, p_amount, 'refunded', (now() at time zone 'Asia/Dhaka')::date,
          v_reason, v_me, now(), p_request_key, v_me)
  returning id into v_id;
  perform app.notify(v.payer_id, 'payment_refunded', v.ref_no || ': টাকা ফেরত রেকর্ড হয়েছে', v.ref_no || ': refund recorded', '/payments');
  return v_id;
end $$;

-- Cancels what is still owed. Money already paid is not touched.
create function public.waive_due(p_due uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.payment_dues;
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then perform app.fail('reason_required'); end if;
  select * into v from public.payment_dues where id = p_due for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.user_id = v_me then perform app.fail('own_payment'); end if;
  if v.waived_reason is not null then perform app.fail('due_closed'); end if;
  if app.pending_amount(p_due) > 0 then perform app.fail('payment_pending'); end if;
  update public.payment_dues set waived_reason = left(trim(p_reason), 500), waived_by = v_me where id = p_due;
  perform app.notify(v.user_id, 'due_waived', v.label_bn || ': মওকুফ করা হয়েছে', v.label_en || ': waived', '/payments');
end $$;

-- Payment gateway. Only server functions can call these ------------------------------------------

-- Starts the gateway session. It checks the rules again, because permission may have been
-- removed since the payment was created. p_caller comes from a verified session token.
create function public.begin_gateway_session(p_payment uuid, p_caller uuid)
returns table (tran_id text, gateway_url text, amount numeric, customer_name text, customer_email text, customer_phone text, label text)
language plpgsql security definer set search_path = pg_catalog, public, app, extensions, pg_temp as $$
declare v public.payments; v_due public.payment_dues; v_perm record; v_session app.gateway_sessions;
begin
  select * into v from public.payments p where p.id = p_payment for update;
  if v.id is null or v.payer_id <> p_caller or v.method <> 'online' or v.entry_type <> 'payment' then
    perform app.fail('not_found');
  end if;
  if v.status = 'awaiting_approval' then perform app.fail('awaiting_approval'); end if;
  if v.status <> 'pending_verification' then perform app.fail('payment_final'); end if;
  select * into v_due from public.payment_dues d where d.id = v.due_id;
  select * into v_perm from app.permissions(p_caller);
  if v_perm.can_pay_online is not true or (v_due.module = 'investment'
     and coalesce(app.setting('investor_online_payments'), 'false'::jsonb) <> 'true'::jsonb) then
    perform app.fail('online_not_allowed');
  end if;
  insert into app.gateway_sessions (tran_id, payment_id)
  values ('P' || encode(gen_random_bytes(12), 'hex'), p_payment)
  on conflict (payment_id) do update set updated_at = now() returning * into v_session;
  insert into public.pii_access_log (viewer, subject, what, reason) values (p_caller, p_caller, 'phone', 'payment gateway');
  return query
  select v_session.tran_id, v_session.gateway_url, v.amount, pr.full_name, u.email::text, app.decrypt(d.phone_enc), v_due.label_en
  from public.profiles pr join auth.users u on u.id = pr.id left join app.personal_data d on d.user_id = pr.id
  where pr.id = p_caller;
end $$;

create function public.save_gateway_url(p_tran_id text, p_url text) returns void
language sql security definer set search_path = pg_catalog, app, pg_temp as $$
  update app.gateway_sessions set gateway_url = p_url, updated_at = now() where tran_id = p_tran_id and outcome = 'open'
$$;

-- Records a result the server function has already checked with the gateway.
-- It is safe to call more than once. Returns paid, failed, duplicate or review.
-- 'review' means money may have arrived but could not be matched, so an admin must check it.
create function public.record_gateway_result(p_tran_id text, p_success boolean, p_val_id text,
  p_amount numeric, p_currency text, p_detail text default '') returns text
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_session app.gateway_sessions; v public.payments; v_outcome text; v_detail text := left(coalesce(p_detail, ''), 200);
begin
  -- Lock the payment first, then the session. This matches the order used elsewhere and avoids deadlocks.
  select p.* into v from public.payments p join app.gateway_sessions s on s.payment_id = p.id
  where s.tran_id = p_tran_id for update of p;
  select * into v_session from app.gateway_sessions where tran_id = p_tran_id for update;
  if v_session.tran_id is null then perform app.fail('not_found'); end if;

  if p_success then
    if v.status = 'paid' and v_session.val_id = p_val_id then
      v_outcome := 'duplicate';
    elsif v.status <> 'pending_verification' then
      v_outcome := 'review';
      v_detail := 'money received for a payment with status ' || v.status;
    elsif p_val_id is null or p_amount is distinct from v.amount or p_currency is distinct from 'BDT' then
      v_outcome := 'review';
      v_detail := 'the amount, currency or validation id does not match';
    elsif exists (select 1 from app.gateway_sessions where val_id = p_val_id) then
      v_outcome := 'review';
      v_detail := 'this validation id was used for another payment';
    else
      v_outcome := 'paid';
      update public.payments set status = 'paid', settled_at = now() where id = v.id;
      update app.gateway_sessions set outcome = 'paid', val_id = p_val_id, updated_at = now() where tran_id = p_tran_id;
      perform app.notify(v.payer_id, 'payment_paid', v.ref_no || ': অনলাইন পেমেন্ট সফল', v.ref_no || ': online payment successful', '/payments');
    end if;
  elsif v.status = 'pending_verification' and v_session.outcome = 'open' then
    v_outcome := 'failed';
    update public.payments set status = 'rejected', reject_reason = 'gateway: payment failed or cancelled', settled_at = now() where id = v.id;
    update app.gateway_sessions set outcome = 'failed', updated_at = now() where tran_id = p_tran_id;
    perform app.notify(v.payer_id, 'payment_failed', v.ref_no || ': অনলাইন পেমেন্ট হয়নি', v.ref_no || ': online payment failed', '/payments');
  else
    v_outcome := 'duplicate';
  end if;

  if v_outcome = 'review' then
    update app.gateway_sessions set outcome = 'review', updated_at = now() where tran_id = p_tran_id and outcome = 'open';
    -- A gateway may repeat the same message, so alert admins only once.
    if not exists (select 1 from public.gateway_events where tran_id = p_tran_id and outcome = 'review') then
      perform app.notify_admins('gateway_review', v.ref_no || ': গেটওয়ের পেমেন্ট হাতে যাচাই করুন',
        v.ref_no || ': check this gateway payment by hand', '/payments');
    end if;
  end if;
  insert into public.gateway_events (tran_id, payment_id, val_id, outcome, detail)
  values (p_tran_id, v.id, p_val_id, v_outcome, v_detail);
  return v_outcome;
end $$;

-- A signed message that could not be fully checked, for example a payment marked as high risk.
create function public.flag_gateway_review(p_tran_id text, p_val_id text, p_detail text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_payment uuid;
begin
  select payment_id into v_payment from app.gateway_sessions where tran_id = p_tran_id;
  if v_payment is null then perform app.fail('not_found'); end if;
  if not exists (select 1 from public.gateway_events where tran_id = p_tran_id and outcome = 'review') then
    perform app.notify_admins('gateway_review', 'গেটওয়ের পেমেন্ট হাতে যাচাই করুন', 'Check a gateway payment by hand', '/payments');
  end if;
  insert into public.gateway_events (tran_id, payment_id, val_id, outcome, detail)
  values (p_tran_id, v_payment, p_val_id, 'review', left(coalesce(p_detail, ''), 200));
end $$;

-- Gateway payments that still need a person to check them.
create function app.open_gateway_reviews() returns setof public.gateway_events
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select distinct on (e.tran_id) e.* from public.gateway_events e
  where e.outcome = 'review'
    and not exists (select 1 from public.gateway_events r where r.tran_id = e.tran_id and r.outcome = 'resolved' and r.id > e.id)
  order by e.tran_id, e.id desc
$$;

create function public.gateway_reviews()
returns table (tran_id text, at timestamptz, detail text, ref_no text, payer_name text, amount numeric)
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  return query select r.tran_id, r.at, r.detail, p.ref_no, pr.full_name, p.amount
  from app.open_gateway_reviews() r left join public.payments p on p.id = r.payment_id
  left join public.profiles pr on pr.id = p.payer_id order by r.at;
end $$;

-- Records what an admin found after checking with the gateway. It never changes the payment itself.
create function public.resolve_gateway_review(p_tran_id text, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  if length(trim(coalesce(p_note, ''))) < 3 then perform app.fail('reason_required'); end if;
  perform 1 from app.gateway_sessions where tran_id = p_tran_id for update;
  insert into public.gateway_events (tran_id, payment_id, val_id, outcome, detail)
  select r.tran_id, r.payment_id, r.val_id, 'resolved', left(trim(p_note), 200)
  from app.open_gateway_reviews() r where r.tran_id = p_tran_id;
  if not found then perform app.fail('not_found'); end if;
end $$;

-- Reports -------------------------------------------------------------------------------------------

-- Your own dues with their balances. Admins get everyone's.
create function public.list_dues()
returns table (id uuid, user_id uuid, user_name text, module text, label_bn text, label_en text, amount numeric,
               paid numeric, pending numeric, balance numeric, required boolean, due_date date,
               application_id uuid, ref_no text, waived_reason text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select d.id, d.user_id, p.full_name, d.module, d.label_bn, d.label_en, d.amount, x.paid, x.pending,
         case when d.waived_reason is null then greatest(d.amount - x.paid, 0) else 0 end,
         d.required, d.due_date, d.application_id, a.ref_no, d.waived_reason
  from public.payment_dues d
  join public.profiles p on p.id = d.user_id
  left join public.land_applications a on a.id = d.application_id
  cross join lateral (select app.net_paid(d.id) as paid, app.pending_amount(d.id) as pending) x
  where app.role() is not null and (d.user_id = auth.uid() or app.is_admin())
  order by d.due_date, d.created_at
$$;

-- Admin dashboard numbers. Only confirmed money counts as collected.
create function public.admin_summary() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  return jsonb_build_object(
    'projects', (select count(*) from public.projects),
    'published', (select count(*) from public.projects where published),
    'applications', (select count(*) from public.land_applications),
    'by_stage', (select coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'label_bn', s.label_bn, 'label_en', s.label_en,
                        'count', (select count(*) from public.land_applications a where a.stage = s.code)) order by s.sort), '[]')
                 from public.workflow_stages s where s.module = 'land' and s.active),
    'collected', (select coalesce(sum(case when status in ('paid','verified') then amount when status = 'refunded' then -amount else 0 end), 0)
                  from public.payments),
    'refunded', (select coalesce(sum(amount), 0) from public.payments where status = 'refunded'),
    'pending', (select coalesce(sum(amount), 0) from public.payments where status in ('awaiting_approval','pending_verification')),
    'outstanding', (select coalesce(sum(greatest(amount - app.net_paid(id), 0)), 0) from public.payment_dues where waived_reason is null),
    'queues', jsonb_build_object(
      'new_applications', (select count(*) from public.land_applications a join public.workflow_stages s on s.code = a.stage where s.queue = 'new_applications'),
      'document_review', (select count(*) from public.land_applications a join public.workflow_stages s on s.code = a.stage where s.queue = 'document_review'),
      'site_visit', (select count(*) from public.land_applications a join public.workflow_stages s on s.code = a.stage
                     where s.kind = 'visit' and not exists (select 1 from public.site_visits v where v.application_id = a.id and v.completed_at >= a.visit_stage_since)),
      'approval', (select count(*) from public.land_applications a join public.workflow_stages s on s.code = a.stage
                   where s.kind not in ('draft','returned','approved','rejected') and exists (
                     select 1 from public.site_visits v where v.application_id = a.id and v.completed_at >= a.visit_stage_since)),
      'payment_approval', (select count(*) from public.payments where status = 'awaiting_approval'),
      'payment_verification', (select count(*) from public.payments where status = 'pending_verification' and method = 'cash'),
      'gateway_review', (select count(*) from app.open_gateway_reviews())));
end $$;
