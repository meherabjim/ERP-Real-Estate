-- The market: land and project shares on offer, bookings, ownership records and daily jobs.
--
-- Rules that always apply:
--   * Nobody but admins can see an offer until a lawyer's review is recorded with its file.
--     Editing the offer cancels the review.
--   * Bookings also need lawyer-reviewed terms, and the buyer's own verified phone and NID.
--   * An offer can never be overbooked, because its row is locked while units are counted.
--   * Someone owns units only while they are fully paid. The payment ledger adds and reverses
--     ownership records automatically, and nobody can edit or delete those records.
-- The app never promises a profit. A lawyer must confirm which approvals a sale needs.

create sequence app.offer_seq;
create sequence app.booking_seq;

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'OFR-' || lpad(nextval('app.offer_seq')::text, 4, '0'),
  kind text not null check (kind in ('share','land')),
  project_id uuid references public.projects (id),
  title_bn text not null check (length(trim(title_bn)) between 3 and 160),
  title_en text not null check (length(trim(title_en)) between 3 and 160),
  description_bn text not null check (length(trim(description_bn)) between 10 and 4000),
  description_en text not null check (length(trim(description_en)) between 10 and 4000),
  address_bn text not null check (length(trim(address_bn)) between 3 and 300),
  address_en text not null check (length(trim(address_en)) between 3 and 300),
  latitude numeric(9,6) not null check (latitude between 20 and 27),     -- Bangladesh
  longitude numeric(9,6) not null check (longitude between 88 and 93),
  land_katha numeric check (land_katha > 0 and land_katha <= 100000),
  unit_price numeric(14,2) not null check (unit_price > 0),
  total_units integer not null check (total_units between 1 and 1000000),
  min_units integer not null default 1 check (min_units >= 1),
  max_units integer not null check (max_units >= 1),                     -- for one person
  pay_days integer not null default 7 check (pay_days between 1 and 90),
  opens_on date,
  closes_on date,
  status text not null default 'draft' check (status in ('draft','upcoming','open','closed')),
  lawyer_name text not null default '',
  lawyer_no text not null default '',
  legal_date date,
  legal_note text not null default '',
  legal_by uuid references public.profiles (id),
  legal_at timestamptz,
  content_at timestamptz not null default now(),   -- when the offer itself last changed
  revision integer not null default 1,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (min_units <= max_units and max_units <= total_units),
  check (kind <> 'share' or project_id is not null),
  check (kind <> 'land' or total_units = 1),       -- a plot is sold whole
  check (closes_on >= opens_on),
  check (status = 'draft' or legal_at is not null),
  check (legal_at is null or (legal_by is not null and legal_date is not null and lawyer_name <> '' and lawyer_no <> ''))
);
create index on public.offers (status);

create table public.offer_bookings (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'BK-' || lpad(nextval('app.booking_seq')::text, 6, '0'),
  offer_id uuid not null references public.offers (id),
  user_id uuid not null references public.profiles (id),
  units integer not null check (units > 0),
  unit_price numeric(14,2) not null check (unit_price > 0),   -- copied when the booking is made
  amount numeric(14,2) not null check (amount = units * unit_price),
  -- requested: waiting for an admin.  approved: waiting for full payment.  completed: fully paid.
  status text not null default 'requested'
    check (status in ('requested','approved','completed','rejected','cancelled','expired')),
  reason text not null default '' check (length(reason) <= 500),
  due_id uuid unique references public.payment_dues (id),
  offer_revision integer not null,        -- the version of the offer the buyer agreed to
  terms_accepted_at timestamptz not null,
  request_key uuid not null,
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_key),
  check (status not in ('approved','completed') or due_id is not null),
  check (status <> 'rejected' or reason <> '')
);
create index on public.offer_bookings (offer_id, status);
create index on public.offer_bookings (user_id);

-- Who owns what. One row is added when units are issued, and another if they are reversed.
create table public.ownership_ledger (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  booking_id uuid not null references public.offer_bookings (id),
  offer_id uuid not null references public.offers (id),
  user_id uuid not null references public.profiles (id),
  units integer not null check (units <> 0),
  entry text not null check (entry in ('issued','reversed')),
  check ((entry = 'issued') = (units > 0))
);
create index on public.ownership_ledger (user_id);
create index on public.ownership_ledger (offer_id);
create trigger ownership_append_only before update or delete or truncate on public.ownership_ledger
  for each statement execute function app.block_change();

-- Payment reminders already sent, so each one is sent only once.
create table app.due_reminders (
  due_id uuid not null references public.payment_dues (id),
  reminder text not null check (reminder in ('before','overdue')),
  created_at timestamptz not null default now(),
  primary key (due_id, reminder)
);

-- Helpers ------------------------------------------------------------------------------------

create function app.today() returns date
language sql stable set search_path = pg_catalog, pg_temp as $$ select (now() at time zone 'Asia/Dhaka')::date $$;

create function app.can_see_offer(p_offer uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.role() is not null and exists (
    select 1 from public.offers o where o.id = p_offer and (o.status in ('upcoming','open')
      or exists (select 1 from public.offer_bookings b where b.offer_id = o.id and b.user_id = auth.uid()))))
$$;

-- Units that are booked or owned, and so cannot be booked by anyone else.
create function app.units_taken(p_offer uuid) returns integer
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(sum(units), 0)::integer from public.offer_bookings
  where offer_id = p_offer and status in ('requested','approved','completed')
$$;

-- Offers (admins) -------------------------------------------------------------------------------

-- An offer can change only while it is not on sale and has never had a booking.
-- Any change cancels the lawyer's review, so the offer goes back to being a draft.
create function public.save_offer(p_id uuid, p_revision integer, p_doc jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.offers; r public.offers; v_id uuid;
begin
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' then perform app.fail('invalid_value'); end if;
  r := jsonb_populate_record(null::public.offers, p_doc);
  if r.kind = 'share' and r.project_id is null then perform app.fail('project_required'); end if;
  if r.closes_on < r.opens_on then perform app.fail('invalid_date'); end if;
  if r.latitude is null or r.longitude is null or r.latitude not between 20 and 27 or r.longitude not between 88 and 93 then
    perform app.fail('offer_location');
  end if;
  if r.unit_price is null or r.unit_price <= 0 or r.unit_price <> round((p_doc ->> 'unit_price')::numeric, 2)
     or (p_doc ->> 'unit_price')::numeric <> r.unit_price then
    perform app.fail('invalid_amount');
  end if;
  if r.kind = 'land' then r.total_units := 1; r.min_units := 1; r.max_units := 1; end if;
  if r.total_units is null or r.min_units is null or r.max_units is null or r.min_units < 1
     or r.min_units > r.max_units or r.max_units > r.total_units then
    perform app.fail('offer_units');
  end if;

  if p_id is null then
    insert into public.offers (kind, project_id, title_bn, title_en, description_bn, description_en, address_bn, address_en,
      latitude, longitude, land_katha, unit_price, total_units, min_units, max_units, pay_days, opens_on, closes_on, created_by)
    values (r.kind, r.project_id, trim(r.title_bn), trim(r.title_en), trim(r.description_bn), trim(r.description_en),
      trim(r.address_bn), trim(r.address_en), r.latitude, r.longitude, r.land_katha, r.unit_price, r.total_units,
      r.min_units, r.max_units, coalesce(r.pay_days, 7), r.opens_on, r.closes_on, v_me)
    returning id into v_id;
    return v_id;
  end if;

  select * into v from public.offers where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if v.status not in ('draft','upcoming') or exists (select 1 from public.offer_bookings where offer_id = p_id) then
    perform app.fail('offer_locked');
  end if;
  update public.offers set kind = r.kind, project_id = r.project_id, title_bn = trim(r.title_bn), title_en = trim(r.title_en),
    description_bn = trim(r.description_bn), description_en = trim(r.description_en), address_bn = trim(r.address_bn),
    address_en = trim(r.address_en), latitude = r.latitude, longitude = r.longitude, land_katha = r.land_katha,
    unit_price = r.unit_price, total_units = r.total_units, min_units = r.min_units, max_units = r.max_units,
    pay_days = coalesce(r.pay_days, 7), opens_on = r.opens_on, closes_on = r.closes_on,
    status = 'draft', lawyer_name = '', lawyer_no = '', legal_date = null, legal_note = '', legal_by = null, legal_at = null,
    content_at = clock_timestamp(), revision = revision + 1
  where id = p_id;
  return p_id;
end $$;

-- An admin records a lawyer's signed review. It needs a file uploaded after the offer last changed.
-- The app cannot tell if the review is real, so the admin must check it.
create function public.record_offer_review(p_id uuid, p_revision integer, p_lawyer text, p_lawyer_no text,
  p_date date, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.offers;
begin
  select * into v from public.offers where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if v.status <> 'draft' then perform app.fail('offer_locked'); end if;
  if length(trim(coalesce(p_lawyer, ''))) < 3 or length(trim(coalesce(p_lawyer_no, ''))) < 2
     or length(trim(coalesce(p_note, ''))) < 3 then
    perform app.fail('lawyer_required');
  end if;
  if p_date is null or p_date > app.today() then perform app.fail('invalid_date'); end if;
  if not exists (select 1 from public.files where kind = 'offer_legal' and ref_id = p_id and created_at >= v.content_at) then
    perform app.fail('legal_file_missing');
  end if;
  update public.offers set lawyer_name = left(trim(p_lawyer), 160), lawyer_no = left(trim(p_lawyer_no), 60), legal_date = p_date,
    legal_note = left(trim(p_note), 1000), legal_by = v_me, legal_at = now(), revision = revision + 1 where id = p_id;
end $$;

-- draft -> upcoming -> open -> closed. A closed offer can open again, and an upcoming one can go back to draft.
create function public.set_offer_status(p_id uuid, p_revision integer, p_status text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.offers;
begin
  perform app.require_admin();
  select * into v from public.offers where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if (v.status, coalesce(p_status, '')) not in (('draft','upcoming'), ('draft','open'), ('upcoming','open'),
      ('upcoming','draft'), ('open','closed'), ('closed','open')) then
    perform app.fail('action_not_allowed');
  end if;
  if p_status in ('upcoming','open') then
    if v.legal_at is null then perform app.fail('legal_review_needed'); end if;
    if not exists (select 1 from public.files where kind = 'offer_photo' and ref_id = p_id) then perform app.fail('photo_required'); end if;
  end if;
  if p_status = 'open' then
    if exists (select 1 from app.current_legal() l join public.legal_documents d on d.id = l.id where d.is_placeholder) then
      perform app.fail('legal_text_not_ready');
    end if;
    if v.closes_on < app.today() then perform app.fail('offer_dates_over'); end if;
  end if;
  update public.offers set status = p_status, revision = revision + 1 where id = p_id;
end $$;

-- Bookings ------------------------------------------------------------------------------------------

-- Releases approved bookings whose last payment date has passed, if no money was paid or is pending.
-- A part-paid booking stays, so an admin can decide what to do with the money.
create function app.release_expired_bookings(p_offer uuid default null) returns integer
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare b record; v_count integer := 0;
begin
  for b in select k.id, k.offer_id, k.due_id, k.user_id, k.ref_no from public.offer_bookings k
           join public.payment_dues d on d.id = k.due_id
           where k.status = 'approved' and d.due_date < app.today() and (p_offer is null or k.offer_id = p_offer)
           order by k.offer_id, k.id loop
    -- The same lock order everywhere: offer, due, booking.
    perform 1 from public.offers where id = b.offer_id for update;
    perform 1 from public.payment_dues where id = b.due_id for update;
    perform 1 from public.offer_bookings where id = b.id and status = 'approved' for update;
    continue when not found;
    continue when app.net_paid(b.due_id) <> 0 or app.pending_amount(b.due_id) <> 0;
    update public.offer_bookings set status = 'expired', reason = 'payment time is over' where id = b.id;
    update public.payment_dues set waived_reason = 'booking closed' where id = b.due_id and waived_reason is null;
    perform app.notify(b.user_id, 'booking_expired', b.ref_no || ': সময়মতো টাকা জমা না হওয়ায় বুকিং বাতিল হয়েছে',
      b.ref_no || ': the booking ended because it was not paid in time', '/portfolio');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create function public.book_offer(p_offer uuid, p_revision integer, p_units integer, p_agree boolean, p_request_key uuid)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v public.offers;
  v_id uuid;
  v_mine integer;
begin
  if p_request_key is null then perform app.fail('invalid_value'); end if;
  -- People who run sales cannot also buy.
  if app.role() in ('super_admin','staff') then perform app.fail('staff_cannot_buy'); end if;
  if p_agree is not true or not app.has_consent(v_me, true) then perform app.fail('consent_required'); end if;
  if not exists (select 1 from public.profiles where id = v_me and phone_verified_at is not null and nid_verified_at is not null) then
    perform app.fail('identity_required');
  end if;
  select * into v from public.offers where id = p_offer for update;
  if v.id is null or not app.can_see_offer(p_offer) then perform app.fail('not_found'); end if;
  select id into v_id from public.offer_bookings where user_id = v_me and request_key = p_request_key;
  if v_id is not null then return v_id; end if;
  -- Someone who is not allowed to pay would only hold units that others could buy.
  if not exists (select 1 from app.permissions(v_me) x where x.can_pay_cash or (x.can_pay_online
                 and (v.kind = 'land' or coalesce(app.setting('investor_online_payments'), 'false'::jsonb) = 'true'::jsonb))) then
    perform app.fail('cannot_pay');
  end if;
  if v.status <> 'open' or v.opens_on > app.today() or v.closes_on < app.today() then perform app.fail('offer_not_open'); end if;
  -- The terms may have been replaced by a placeholder after the offer opened.
  if exists (select 1 from app.current_legal() l join public.legal_documents d on d.id = l.id where d.is_placeholder) then
    perform app.fail('legal_text_not_ready');
  end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if p_units is null or p_units < v.min_units then perform app.fail('offer_units'); end if;

  perform app.release_expired_bookings(p_offer);
  select coalesce(sum(units), 0) into v_mine from public.offer_bookings
  where offer_id = p_offer and user_id = v_me and status in ('requested','approved','completed');
  if v_mine + p_units > v.max_units then perform app.fail('person_limit'); end if;
  if app.units_taken(p_offer) + p_units > v.total_units then perform app.fail('not_enough_units'); end if;

  insert into public.offer_bookings (offer_id, user_id, units, unit_price, amount, offer_revision, terms_accepted_at, request_key)
  values (p_offer, v_me, p_units, v.unit_price, p_units * v.unit_price, v.revision, now(), p_request_key) returning id into v_id;
  perform app.notify_admins('booking_review', v.ref_no || ': নতুন বুকিং এসেছে', v.ref_no || ': new booking', '/market/' || p_offer);
  return v_id;
end $$;

-- Approving a booking creates the amount to pay. The buyer pays it under Payments.
create function public.decide_booking(p_id uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_admin();
  b public.offer_bookings;
  v public.offers;
  v_due uuid;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
begin
  if p_approve is null then perform app.fail('invalid_value'); end if;
  select * into b from public.offer_bookings where id = p_id;
  if b.id is null then perform app.fail('not_found'); end if;
  select * into v from public.offers where id = b.offer_id for update;
  select * into b from public.offer_bookings where id = p_id for update;
  if b.status <> 'requested' then perform app.fail('booking_decided'); end if;
  if b.user_id = v_me then perform app.fail('own_payment'); end if;
  if not p_approve then
    if length(v_reason) < 3 then perform app.fail('reason_required'); end if;
    update public.offer_bookings set status = 'rejected', reason = v_reason, decided_by = v_me, decided_at = now() where id = p_id;
    perform app.notify(b.user_id, 'booking_rejected', b.ref_no || ': বুকিং অনুমোদিত হয়নি', b.ref_no || ': booking not approved', '/portfolio');
    return;
  end if;
  if not exists (select 1 from public.profiles where id = b.user_id and active
                 and phone_verified_at is not null and nid_verified_at is not null) then
    perform app.fail('identity_required');
  end if;
  insert into public.payment_dues (user_id, module, label_bn, label_en, amount, project_id, due_date)
  values (b.user_id, case v.kind when 'share' then 'investment' else 'land' end,
          v.title_bn || ' (' || b.ref_no || ')', v.title_en || ' (' || b.ref_no || ')', b.amount, v.project_id, app.today() + v.pay_days)
  returning id into v_due;
  update public.offer_bookings set status = 'approved', reason = v_reason, due_id = v_due, decided_by = v_me, decided_at = now()
  where id = p_id;
  perform app.notify(b.user_id, 'booking_approved', b.ref_no || ': বুকিং অনুমোদিত, এখন টাকা জমা দিন',
    b.ref_no || ': booking approved, please pay now', '/portfolio');
end $$;

-- Buyers can cancel their own booking before paying anything.
create function public.cancel_booking(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); b public.offer_bookings;
begin
  select * into b from public.offer_bookings where id = p_id and user_id = v_me;
  if b.id is null then perform app.fail('not_found'); end if;
  perform 1 from public.offers where id = b.offer_id for update;
  select * into b from public.offer_bookings where id = p_id;  -- it may have been approved while waiting
  if b.due_id is not null then perform 1 from public.payment_dues where id = b.due_id for update; end if;
  select * into b from public.offer_bookings where id = p_id for update;
  if b.status not in ('requested','approved') then perform app.fail('booking_decided'); end if;
  if b.due_id is not null and (app.net_paid(b.due_id) <> 0 or app.pending_amount(b.due_id) <> 0) then
    perform app.fail('payment_pending');
  end if;
  update public.offer_bookings set status = 'cancelled', reason = 'cancelled by the buyer' where id = p_id;
  if b.due_id is not null then
    update public.payment_dues set waived_reason = 'booking closed' where id = b.due_id and waived_reason is null;
  end if;
end $$;

-- Ownership follows the payment ledger --------------------------------------------------------------

-- Locking the booking makes two payments verified at the same moment count one after the other.
create function app.settle_booking() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare b public.offer_bookings; v_paid numeric; v_owned integer;
begin
  if new.status not in ('paid','verified','refunded') then return null; end if;
  select * into b from public.offer_bookings where due_id = new.due_id for update;
  if b.id is null or b.status not in ('approved','completed') then return null; end if;
  v_paid := app.net_paid(b.due_id);
  select coalesce(sum(units), 0) into v_owned from public.ownership_ledger where booking_id = b.id;
  if v_paid >= b.amount and v_owned = 0 then
    update public.offer_bookings set status = 'completed' where id = b.id;
    insert into public.ownership_ledger (booking_id, offer_id, user_id, units, entry)
    values (b.id, b.offer_id, b.user_id, b.units, 'issued');
    perform app.notify(b.user_id, 'ownership_issued', b.ref_no || ': পুরো টাকা যাচাই হয়েছে, মালিকানার রেকর্ড যোগ হয়েছে',
      b.ref_no || ': fully paid, your ownership record has been added', '/portfolio');
  elsif v_paid < b.amount and v_owned > 0 then
    -- After any refund the booking is no longer fully paid. The units stay reserved until the rest
    -- is paid again, or everything is refunded and an admin closes the due.
    update public.offer_bookings set status = 'approved' where id = b.id;
    insert into public.ownership_ledger (booking_id, offer_id, user_id, units, entry)
    values (b.id, b.offer_id, b.user_id, -b.units, 'reversed');
    perform app.notify(b.user_id, 'ownership_reversed', b.ref_no || ': টাকা ফেরত হওয়ায় মালিকানার রেকর্ড তুলে নেওয়া হয়েছে',
      b.ref_no || ': your ownership record was reversed after a refund', '/portfolio');
    perform app.notify_admins('ownership_reversed', b.ref_no || ': টাকা ফেরতের পরে মালিকানার রেকর্ড তুলে নেওয়া হয়েছে',
      b.ref_no || ': ownership was reversed after a refund', '/market/' || b.offer_id);
  end if;
  return null;
end $$;
create trigger settle_booking after insert or update of status on public.payments
  for each row execute function app.settle_booking();

-- A booking's due can be waived only when none of the buyer's money is left in it.
-- Waiving it closes the booking and releases its units. It never gives away ownership.
create function app.close_booking_on_waive() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare b public.offer_bookings;
begin
  if old.waived_reason is not null or new.waived_reason is null then return new; end if;
  select * into b from public.offer_bookings where due_id = new.id for update;
  if b.id is null or b.status in ('cancelled','expired') then return new; end if;
  if app.net_paid(new.id) <> 0 then perform app.fail('refund_first'); end if;
  update public.offer_bookings set status = 'cancelled', reason = left(new.waived_reason, 500) where id = b.id;
  return new;
end $$;
create trigger close_booking_on_waive before update of waived_reason on public.payment_dues
  for each row execute function app.close_booking_on_waive();

-- What people see -------------------------------------------------------------------------------------

-- Offers the user can see, with the number of units left. Other buyers' names are never included.
create function public.list_offers()
returns table (id uuid, ref_no text, kind text, status text, project_id uuid, project_name text,
  title_bn text, title_en text, description_bn text, description_en text, address_bn text, address_en text,
  latitude numeric, longitude numeric, land_katha numeric, unit_price numeric, total_units integer,
  min_units integer, max_units integer, pay_days integer, opens_on date, closes_on date, revision integer,
  available integer, can_book boolean, photo_id uuid, reviewed boolean)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select o.id, o.ref_no, o.kind, o.status, o.project_id, p.name,
         o.title_bn, o.title_en, o.description_bn, o.description_en, o.address_bn, o.address_en,
         o.latitude, o.longitude, o.land_katha, o.unit_price, o.total_units,
         o.min_units, o.max_units, o.pay_days, o.opens_on, o.closes_on, o.revision,
         x.available,
         o.status = 'open' and coalesce(o.opens_on <= app.today(), true) and coalesce(o.closes_on >= app.today(), true)
           and x.available >= o.min_units
           and not exists (select 1 from app.current_legal() l join public.legal_documents d on d.id = l.id where d.is_placeholder),
         (select f.id from public.files f where f.kind = 'offer_photo' and f.ref_id = o.id order by f.created_at limit 1),
         o.legal_at is not null
  from public.offers o
  left join public.projects p on p.id = o.project_id
  cross join lateral (select greatest(o.total_units - app.units_taken(o.id), 0) as available) x
  where app.can_see_offer(o.id)
  order by case o.status when 'open' then 1 when 'upcoming' then 2 when 'draft' then 3 else 4 end, o.created_at desc
$$;

-- Daily jobs --------------------------------------------------------------------------------------------

-- Releases unpaid bookings and sends payment reminders. A schedule runs it once a day, and running
-- it again is safe. It returns how many bookings it released and how many reminders it sent.
create function public.run_daily_jobs() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare d record; v_released integer; v_sent integer := 0; v_kind text;
begin
  v_released := app.release_expired_bookings();
  for d in select x.* from public.payment_dues x
           where x.waived_reason is null and x.due_date <= app.today() + 3 and app.net_paid(x.id) < x.amount
             and app.pending_amount(x.id) < x.amount - app.net_paid(x.id) loop
    v_kind := case when d.due_date < app.today() then 'overdue' else 'before' end;
    insert into app.due_reminders (due_id, reminder) values (d.id, v_kind) on conflict do nothing;
    if found then
      if v_kind = 'overdue' then
        perform app.notify(d.user_id, 'payment_overdue', 'টাকা জমার তারিখ পার হয়েছে: ' || d.label_bn, 'Payment overdue: ' || d.label_en, '/payments');
      else
        perform app.notify(d.user_id, 'payment_reminder', 'টাকা জমার শেষ তারিখ কাছে: ' || d.label_bn, 'Payment due soon: ' || d.label_en, '/payments');
      end if;
      v_sent := v_sent + 1;
    end if;
  end loop;
  return jsonb_build_object('released', v_released, 'reminders', v_sent);
end $$;

-- Files ---------------------------------------------------------------------------------------------------

alter table public.files drop constraint files_kind_check;
alter table public.files add constraint files_kind_check check (kind in
  ('application_doc','site_photo','nid','receipt','project_photo','soil_report','offer_photo','offer_legal'));

-- These add the two new kinds, and leave the rules for the older kinds unchanged.
alter function app.can_add_file(text, uuid) rename to can_add_older_file;
create function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind in ('offer_photo','offer_legal')
    then app.is_admin() and exists (select 1 from public.offers where id = p_ref and status = 'draft')
    else app.can_add_older_file(p_kind, p_ref) end
$$;
alter function app.can_read_file(text, uuid) rename to can_read_older_file;
create function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case p_kind when 'offer_photo' then app.can_see_offer(p_ref)
                     when 'offer_legal' then app.is_admin()
                     else app.can_read_older_file(p_kind, p_ref) end
$$;
-- A policy stays linked to the function it was created with, even after a rename.
drop policy read on public.files;
create policy read on public.files for select to authenticated using (app.can_read_file(kind, ref_id));

-- Offer photos must be images. Admins are told when someone uploads their own NID, so they can check it.
create function app.check_new_file() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if new.kind = 'offer_photo' and new.mime not like 'image/%' then perform app.fail('image_required'); end if;
  -- A buyer agrees to what they can see, so photos and legal files change only in a draft.
  if new.kind in ('offer_photo','offer_legal') then
    perform 1 from public.offers where id = new.ref_id and status = 'draft' for update;
    if not found then perform app.fail('offer_locked'); end if;
  end if;
  if new.kind = 'offer_photo' then
    update public.offers set lawyer_name = '', lawyer_no = '', legal_date = null, legal_note = '', legal_by = null, legal_at = null,
      content_at = clock_timestamp(), revision = revision + 1 where id = new.ref_id;
  elsif new.kind = 'nid' and new.uploaded_by = new.ref_id then
    perform app.notify_admins('identity_review', 'একজনের NID যাচাই করতে হবে', 'An NID needs to be checked', '/people');
  end if;
  return new;
end $$;
create trigger check_new_file before insert on public.files for each row execute function app.check_new_file();

-- Access --------------------------------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['offers','offer_bookings','ownership_ledger'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit()', t);
  end loop;
end $$;
alter table app.due_reminders enable row level security;
revoke all on app.due_reminders from public, anon, authenticated;
create trigger audit after insert or update or delete on app.due_reminders for each row execute function app.audit();
create trigger touch before update on public.offers for each row execute function app.touch();
create trigger touch before update on public.offer_bookings for each row execute function app.touch();
-- The full record, with the lawyer's details, is for admins. Everyone else uses list_offers().
create policy read on public.offers for select to authenticated using (app.is_admin());
create policy read on public.offer_bookings for select to authenticated
  using (app.role() is not null and (user_id = auth.uid() or app.is_admin()));
create policy read on public.ownership_ledger for select to authenticated
  using (app.role() is not null and (user_id = auth.uid() or app.is_admin()));
revoke all on sequence app.offer_seq, app.booking_seq from public, anon, authenticated;

revoke all on function
  app.today(), app.can_see_offer(uuid), app.units_taken(uuid), app.release_expired_bookings(uuid), app.settle_booking(),
  app.close_booking_on_waive(), app.check_new_file(), app.can_add_file(text, uuid), app.can_add_older_file(text, uuid),
  app.can_read_file(text, uuid), app.can_read_older_file(text, uuid),
  public.save_offer(uuid, integer, jsonb), public.record_offer_review(uuid, integer, text, text, date, text),
  public.set_offer_status(uuid, integer, text), public.book_offer(uuid, integer, integer, boolean, uuid),
  public.decide_booking(uuid, boolean, text), public.cancel_booking(uuid), public.list_offers(), public.run_daily_jobs()
from public, anon, authenticated, service_role;
grant execute on function app.can_read_file(text, uuid),
  public.save_offer(uuid, integer, jsonb), public.record_offer_review(uuid, integer, text, text, date, text),
  public.set_offer_status(uuid, integer, text), public.book_offer(uuid, integer, integer, boolean, uuid),
  public.decide_booking(uuid, boolean, text), public.cancel_booking(uuid), public.list_offers()
to authenticated;
grant execute on function public.run_daily_jobs() to service_role;
