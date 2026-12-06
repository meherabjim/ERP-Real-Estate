-- One kind of user, with one dashboard. Users can ask to sell land, buy land or shares, invest in a project,
-- and buy or rent a flat.

-- One kind of user --------------------------------------------------------------------------------------
-- Landowners, investors, contractors and tenants all become "User". Nobody's payment permissions, limits or
-- parts of the app change: anything their old role gave them differently becomes their own setting.

update public.role_defaults set label_bn = 'ব্যবহারকারী', label_en = 'User' where role = 'landowner';

update public.profiles p set
  role = 'landowner',
  can_pay_online = coalesce(p.can_pay_online, nullif(d.can_pay_online, u.can_pay_online)),
  can_pay_cash = coalesce(p.can_pay_cash, nullif(d.can_pay_cash, u.can_pay_cash)),
  no_approval_limit = p.no_approval_limit or (p.approval_threshold is null and d.approval_threshold is null and u.approval_threshold is not null),
  approval_threshold = coalesce(p.approval_threshold, case when d.approval_threshold is distinct from u.approval_threshold then d.approval_threshold end),
  modules = coalesce(p.modules, case when not (d.modules @> u.modules and d.modules <@ u.modules) then d.modules end)
from public.role_defaults d, public.role_defaults u
where d.role = p.role and u.role = 'landowner' and p.role in ('investor','contractor','tenant');

-- The old roles can no longer be given to anyone.
create or replace function public.admin_update_user(p_user uuid, p_role text, p_active boolean, p_can_pay_online boolean,
  p_can_pay_cash boolean, p_threshold numeric, p_no_limit boolean, p_can_verify_cash boolean,
  p_modules text[], p_queues text[]) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid; v_role text := case when p_role in ('investor','contractor','tenant') then 'landowner' else p_role end;
begin
  -- One change at a time, so two admins cannot demote each other at the same moment.
  perform pg_advisory_xact_lock(hashtext('admin_update_user'));
  v_me := app.require_admin();
  -- An admin cannot demote or deactivate themselves, so one active admin always remains.
  if p_user = v_me and (v_role <> 'super_admin' or p_active is not true) then perform app.fail('own_account'); end if;
  if p_threshold < 0 then perform app.fail('invalid_amount'); end if;
  update public.profiles set
    role = v_role, active = p_active, can_pay_online = p_can_pay_online, can_pay_cash = p_can_pay_cash,
    approval_threshold = p_threshold, no_approval_limit = coalesce(p_no_limit, false),
    can_verify_cash = p_can_verify_cash, modules = p_modules,
    queues = case when v_role = 'staff' then coalesce(p_queues, '{}') else '{}' end
  where id = p_user;
  if not found then perform app.fail('not_found'); end if;
end $$;

-- Selling land ---------------------------------------------------------------------------------------------

insert into public.form_fields (key, label_bn, label_en, type, options, required, sort) values
  ('purpose', 'জমি দিয়ে কী করতে চান', 'What you want to do with the land', 'select',
   '[{"value":"sell","bn":"পুরো জমি বিক্রি","en":"Sell all the land"},{"value":"joint","bn":"যৌথভাবে ভবন নির্মাণ","en":"Build together"},{"value":"discuss","bn":"আলোচনা করে ঠিক করব","en":"Decide after talking"}]', false, 5),
  ('expected_price', 'প্রত্যাশিত দাম (টাকা)', 'Expected price (BDT)', 'number', '[]', false, 72)
on conflict (key) do nothing;

-- Investing in a project -------------------------------------------------------------------------------------
-- This uses the same strict rules as selling shares: a lawyer's review with its file, final legal text, a
-- verified phone and NID, an admin's approval, then units x price to pay. Full payment adds the record.
-- A lawyer must confirm which approvals are needed before the public is asked to invest.

alter table public.offers drop constraint offers_kind_check;
alter table public.offers add constraint offers_kind_check check (kind in ('share','land','invest'));
alter table public.offers add constraint offers_invest_project check (kind <> 'invest' or project_id is not null);

-- What the applicant wrote, if anything.
alter table public.offer_bookings add column note text not null default '' check (length(note) <= 500);

alter function public.save_offer(uuid, integer, jsonb) set schema app;
alter function app.save_offer(uuid, integer, jsonb) rename to save_any_offer;
create function public.save_offer(p_id uuid, p_revision integer, p_doc jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  if p_doc ->> 'kind' = 'invest' and nullif(p_doc ->> 'project_id', '') is null then perform app.fail('project_required'); end if;
  return app.save_any_offer(p_id, p_revision, p_doc);
end $$;

-- Sends a booking or an investment application with a note. Trying again with the same key changes nothing.
create function public.apply_offer(p_offer uuid, p_revision integer, p_units integer, p_agree boolean, p_note text, p_request_key uuid)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v_id uuid; v_note text := trim(coalesce(p_note, ''));
begin
  if length(v_note) > 500 then perform app.fail('too_long'); end if;
  select id into v_id from public.offer_bookings where user_id = v_me and request_key = p_request_key;
  if v_id is not null then return v_id; end if;
  v_id := public.book_offer(p_offer, p_revision, p_units, p_agree, p_request_key);
  update public.offer_bookings set note = v_note where id = v_id and user_id = v_me and v_note <> '';
  return v_id;
end $$;

create or replace function public.decide_booking(p_id uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_admin();
  b public.offer_bookings;
  v public.offers;
  v_due uuid;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_bn text;
  v_en text;
begin
  if p_approve is null then perform app.fail('invalid_value'); end if;
  select * into b from public.offer_bookings where id = p_id;
  if b.id is null then perform app.fail('not_found'); end if;
  select * into v from public.offers where id = b.offer_id for update;
  select * into b from public.offer_bookings where id = p_id for update;
  if b.status <> 'requested' then perform app.fail('booking_decided'); end if;
  if b.user_id = v_me then perform app.fail('own_payment'); end if;
  v_bn := case when v.kind = 'invest' then 'বিনিয়োগের আবেদন' else 'বুকিং' end;
  v_en := case when v.kind = 'invest' then 'investment application' else 'booking' end;
  if not p_approve then
    if length(v_reason) < 3 then perform app.fail('reason_required'); end if;
    update public.offer_bookings set status = 'rejected', reason = v_reason, decided_by = v_me, decided_at = now() where id = p_id;
    perform app.notify(b.user_id, 'booking_rejected', b.ref_no || ': ' || v_bn || ' অনুমোদিত হয়নি', b.ref_no || ': ' || v_en || ' not approved', '/portfolio');
    return;
  end if;
  if not exists (select 1 from public.profiles where id = b.user_id and active
                 and phone_verified_at is not null and nid_verified_at is not null) then
    perform app.fail('identity_required');
  end if;
  insert into public.payment_dues (user_id, module, label_bn, label_en, amount, project_id, due_date)
  values (b.user_id, case when v.kind in ('share','invest') then 'investment' else 'land' end,
          v.title_bn || ' (' || b.ref_no || ')', v.title_en || ' (' || b.ref_no || ')', b.amount, v.project_id, app.today() + v.pay_days)
  returning id into v_due;
  update public.offer_bookings set status = 'approved', reason = v_reason, due_id = v_due, decided_by = v_me, decided_at = now()
  where id = p_id;
  perform app.notify(b.user_id, 'booking_approved', b.ref_no || ': ' || v_bn || ' অনুমোদিত, এখন টাকা জমা দিন',
    b.ref_no || ': ' || v_en || ' approved, please pay now', '/portfolio');
end $$;

-- Asking to buy or rent a flat, shop or parking space -------------------------------------------------------------
-- A request costs nothing. Approval only makes a draft agreement. Nothing is owed until the agreement is signed
-- and made active, with all the rules from migration 1300.

alter table public.property_units
  add column published boolean not null default false,
  add column sale_price numeric(14,2) check (sale_price > 0),
  add column rent_price numeric(14,2) check (rent_price > 0),    -- for each month
  add column details_bn text not null default '' check (length(details_bn) <= 2000),
  add column details_en text not null default '' check (length(details_en) <= 2000),
  add constraint published_price check (not published or sale_price is not null or rent_price is not null);

create sequence app.flat_request_seq;
create table public.flat_requests (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'FLT-' || lpad(nextval('app.flat_request_seq')::text, 5, '0'),
  unit_id uuid not null references public.property_units (id),
  user_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('sale','rent')),
  price numeric(14,2) not null check (price > 0),      -- copied when the request is sent
  note text not null default '' check (length(note) <= 500),
  status text not null default 'requested' check (status in ('requested','approved','rejected','cancelled')),
  reason text not null default '' check (length(reason) <= 500),
  agreement_id uuid unique references public.property_agreements (id),
  terms_accepted_at timestamptz not null,
  request_key uuid not null,
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_key),
  check (status <> 'approved' or agreement_id is not null),
  check (status <> 'rejected' or reason <> '')
);
create unique index one_open_flat_request on public.flat_requests (unit_id, user_id) where status = 'requested';
create index on public.flat_requests (user_id);

create function public.set_unit_listing(p_unit uuid, p_published boolean, p_sale numeric, p_rent numeric, p_bn text, p_en text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  if p_sale <= 0 or p_rent <= 0 or p_sale <> round(p_sale, 2) or p_rent <> round(p_rent, 2) or p_sale > 1e11 or p_rent > 1e11 then
    perform app.fail('invalid_amount');
  end if;
  if p_published and p_sale is null and p_rent is null then perform app.fail('listing_price'); end if;
  if (trim(coalesce(p_bn, '')) = '') <> (trim(coalesce(p_en, '')) = '') then perform app.fail('both_languages'); end if;
  update public.property_units set published = coalesce(p_published, false), sale_price = p_sale, rent_price = p_rent,
    details_bn = trim(coalesce(p_bn, '')), details_en = trim(coalesce(p_en, '')) where id = p_unit;
  if not found then perform app.fail('not_found'); end if;
end $$;

-- A unit is free if it has no active agreement, and no approved request whose agreement is still a draft.
create function app.unit_free(p_unit uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select not exists (select 1 from public.property_agreements a where a.unit_id = p_unit and (a.status = 'active'
    or (a.status = 'draft' and exists (select 1 from public.flat_requests r where r.agreement_id = a.id and r.status = 'approved'))))
$$;
create function app.legal_is_final() returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select not exists (select 1 from app.current_legal() l join public.legal_documents d on d.id = l.id where d.is_placeholder)
$$;

-- Published units that are free, and any the user has asked for. It never includes anyone else's requests.
create function public.list_flats()
returns table (id uuid, code text, kind text, name_bn text, name_en text, floor integer, area_sqft numeric, details_bn text, details_en text,
  project_id uuid, project_name text, project_name_en text, location text, location_en text, sale_price numeric, rent_price numeric,
  can_buy boolean, can_rent boolean, photo_id uuid, requested boolean)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select u.id, u.code, u.kind, u.name_bn, u.name_en, u.floor, u.area_sqft, u.details_bn, u.details_en,
         u.project_id, p.name, p.name_en, p.location, p.location_en, u.sale_price, u.rent_price,
         x.free and u.sale_price is not null and app.legal_is_final(), x.free and u.rent_price is not null,
         (select f.id from public.files f where f.kind = 'unit_photo' and f.ref_id = u.id order by f.created_at limit 1),
         x.mine
  from public.property_units u
  left join public.projects p on p.id = u.project_id and (p.published or app.is_admin())
  cross join lateral (select app.unit_free(u.id) as free,
    exists (select 1 from public.flat_requests r where r.unit_id = u.id and r.user_id = auth.uid() and r.status = 'requested') as mine) x
  where app.role() is not null and u.published and (x.free or x.mine)
  order by u.created_at desc
$$;

create function public.request_flat(p_unit uuid, p_kind text, p_price numeric, p_note text, p_agree boolean, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); u public.property_units; v_id uuid; v_ref text; v_price numeric; v_note text := trim(coalesce(p_note, ''));
begin
  if p_request_key is null then perform app.fail('invalid_value'); end if;
  if app.role() in ('super_admin','staff') then perform app.fail('staff_cannot_buy'); end if;
  if p_agree is not true or not app.has_consent(v_me, true) then perform app.fail('consent_required'); end if;
  if length(v_note) > 500 then perform app.fail('too_long'); end if;
  select id into v_id from public.flat_requests where user_id = v_me and request_key = p_request_key;
  if v_id is not null then return v_id; end if;
  perform pg_advisory_xact_lock(hashtext('flat_request:' || v_me::text));
  if (select count(*) from public.flat_requests where user_id = v_me and status = 'requested') >= 10 then perform app.fail('too_many_requests'); end if;
  select * into u from public.property_units where id = p_unit for update;
  if u.id is null or not u.published then perform app.fail('not_found'); end if;
  if not app.unit_free(p_unit) then perform app.fail('unit_taken'); end if;
  v_price := case p_kind when 'sale' then u.sale_price when 'rent' then u.rent_price end;
  if v_price is null then perform app.fail('listing_price'); end if;
  -- The user must have seen this exact price.
  if v_price is distinct from p_price then perform app.fail('changed_elsewhere'); end if;
  if p_kind = 'sale' and not app.legal_is_final() then perform app.fail('legal_text_not_ready'); end if;
  if exists (select 1 from public.flat_requests where unit_id = p_unit and user_id = v_me and status = 'requested') then
    perform app.fail('already_exists');
  end if;
  insert into public.flat_requests (unit_id, user_id, kind, price, note, terms_accepted_at, request_key)
  values (p_unit, v_me, p_kind, v_price, v_note, now(), p_request_key) returning id, ref_no into v_id, v_ref;
  perform app.notify_admins('flat_request', v_ref || ': ফ্ল্যাট বা দোকানের আবেদন এসেছে', v_ref || ': new request for a flat or shop', '/property');
  return v_id;
end $$;

-- Approval makes a draft agreement, which the admin then completes. A sale starts with one instalment for the
-- full price in 30 days. The admin can change that before the agreement is signed.
create function public.decide_flat_request(p_id uuid, p_approve boolean, p_reason text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); r public.flat_requests; v_reason text := left(trim(coalesce(p_reason, '')), 500); v_agreement uuid;
begin
  if p_approve is null then perform app.fail('invalid_value'); end if;
  select * into r from public.flat_requests where id = p_id;
  if r.id is null then perform app.fail('not_found'); end if;
  perform 1 from public.property_units where id = r.unit_id for update;   -- the same lock order as request_flat()
  select * into r from public.flat_requests where id = p_id for update;
  if r.status <> 'requested' then perform app.fail('booking_decided'); end if;
  if not p_approve then
    if length(v_reason) < 3 then perform app.fail('reason_required'); end if;
    update public.flat_requests set status = 'rejected', reason = v_reason, decided_by = v_me, decided_at = now() where id = p_id;
    perform app.notify(r.user_id, 'flat_request_decided', r.ref_no || ': আবেদন অনুমোদিত হয়নি', r.ref_no || ': your request was not approved', '/flats');
    return null;
  end if;
  if not exists (select 1 from public.profiles where id = r.user_id and active and app.is_customer_role(role)
                 and phone_verified_at is not null and nid_verified_at is not null) then
    perform app.fail('identity_required');
  end if;
  if not app.unit_free(r.unit_id) then perform app.fail('unit_taken'); end if;
  if r.kind = 'sale' and not app.legal_is_final() then perform app.fail('legal_text_not_ready'); end if;
  insert into public.property_agreements (unit_id, user_id, kind, starts_on, amount, installments, created_by)
  values (r.unit_id, r.user_id, r.kind, app.today(), r.price,
          case when r.kind = 'sale' then jsonb_build_array(jsonb_build_object('due_on', app.today() + 30, 'amount', r.price)) else '[]'::jsonb end, v_me)
  returning id into v_agreement;
  update public.flat_requests set status = 'approved', reason = v_reason, agreement_id = v_agreement, decided_by = v_me, decided_at = now() where id = p_id;
  perform app.notify(r.user_id, 'flat_request_decided', r.ref_no || ': আবেদন অনুমোদিত, এখন চুক্তি তৈরি হবে',
    r.ref_no || ': request approved, your agreement is being prepared', '/flats');
  return v_agreement;
end $$;

create function public.cancel_flat_request(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  update public.flat_requests set status = 'cancelled' where id = p_id and user_id = app.require_user() and status = 'requested';
  if not found then perform app.fail('booking_decided'); end if;
end $$;

-- Files ----------------------------------------------------------------------------------------------------------

alter table public.files drop constraint files_kind_check;
alter table public.files add constraint files_kind_check check (kind in
  ('application_doc','site_photo','nid','receipt','project_photo','soil_report','offer_photo','offer_legal','build_photo','build_receipt',
   'bill_doc','agreement','unit_photo'));

alter function app.can_add_file(text, uuid) rename to can_add_file_1300;
create function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind = 'unit_photo' then app.is_admin() and exists (select 1 from public.property_units where id = p_ref)
                   and (select count(*) from public.files f where f.kind = p_kind and f.ref_id = p_ref) < 10
              else app.can_add_file_1300(p_kind, p_ref) end
$$;
alter function app.can_read_file(text, uuid) rename to can_read_file_1300;
create function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind = 'unit_photo' then app.is_admin() or (app.role() is not null
                   and exists (select 1 from public.property_units where id = p_ref and published))
              else app.can_read_file_1300(p_kind, p_ref) end
$$;

-- A policy remembers the function itself, not its name, so it must be pointed at the new one.
drop policy read on public.files;
create policy read on public.files for select to authenticated using (app.can_read_file(kind, ref_id));

-- Access ------------------------------------------------------------------------------------------------------------

alter table public.flat_requests enable row level security;
revoke all on public.flat_requests from public, anon, authenticated;
grant select on public.flat_requests to authenticated;
create policy read on public.flat_requests for select to authenticated using (
  app.is_admin() or (user_id = auth.uid() and app.role() is not null));
create trigger audit after insert or update or delete on public.flat_requests for each row execute function app.audit();
create trigger touch before update on public.flat_requests for each row execute function app.touch();
revoke all on sequence app.flat_request_seq from public, anon, authenticated;

revoke all on function
  app.save_any_offer(uuid, integer, jsonb), app.unit_free(uuid), app.legal_is_final(),
  app.can_add_file_1300(text, uuid), app.can_read_file_1300(text, uuid), app.can_add_file(text, uuid), app.can_read_file(text, uuid),
  public.save_offer(uuid, integer, jsonb), public.apply_offer(uuid, integer, integer, boolean, text, uuid),
  public.set_unit_listing(uuid, boolean, numeric, numeric, text, text), public.list_flats(),
  public.request_flat(uuid, text, numeric, text, boolean, uuid), public.decide_flat_request(uuid, boolean, text),
  public.cancel_flat_request(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  app.can_add_file(text, uuid), app.can_read_file(text, uuid),
  public.save_offer(uuid, integer, jsonb), public.apply_offer(uuid, integer, integer, boolean, text, uuid),
  public.set_unit_listing(uuid, boolean, numeric, numeric, text, text), public.list_flats(),
  public.request_flat(uuid, text, numeric, text, boolean, uuid), public.decide_flat_request(uuid, boolean, text),
  public.cancel_flat_request(uuid)
to authenticated;
