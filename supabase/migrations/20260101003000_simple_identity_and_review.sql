-- A phone number and an uploaded NID are enough to buy, rent or apply: nobody has to verify them by hand.
-- A land application is decided in one step: the admin looks at the papers and approves or rejects it.

create function app.identity_ready(p_user uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from app.personal_data where user_id = p_user and phone_hash is not null)
     and exists (select 1 from public.files where kind = 'nid' and ref_id = p_user)
$$;
revoke all on function app.identity_ready(uuid) from public, anon, authenticated, service_role;

create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select jsonb_build_object(
    'id', p.id, 'full_name', p.full_name, 'role', p.role, 'queues', p.queues,
    'phone_verified_at', p.phone_verified_at, 'nid_verified_at', p.nid_verified_at,
    'has_phone', coalesce(d.phone_hash is not null, false), 'has_nid', coalesce(d.nid_hash is not null, false),
    'has_consent', app.has_consent(p.id, true), 'identity_ready', app.identity_ready(p.id),
    'has_nid_file', exists (select 1 from public.files f where f.kind = 'nid' and f.ref_id = p.id),
    'can_pay_online', x.can_pay_online, 'can_pay_cash', x.can_pay_cash,
    'approval_threshold', x.approval_threshold, 'can_verify_cash', x.can_verify_cash, 'modules', x.modules)
  from public.profiles p cross join lateral app.permissions(p.id) x
  left join app.personal_data d on d.user_id = p.id
  where p.id = auth.uid() and p.active
$$;

create or replace function public.book_offer(p_offer uuid, p_revision integer, p_units integer, p_agree boolean, p_request_key uuid)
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
  if not exists (select 1 from public.profiles where id = v_me and app.identity_ready(id)) then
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
                 and app.identity_ready(id)) then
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

create or replace function public.decide_flat_request(p_id uuid, p_approve boolean, p_reason text) returns uuid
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
                 and app.identity_ready(id)) then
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

create or replace function public.activate_agreement(p_id uuid, p_revision integer, p_lawyer text, p_lawyer_no text, p_legal_date date) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v public.property_agreements; x record; n integer := 0;
begin
  select * into v from public.property_agreements where id = p_id for update;
  if v.id is null then perform app.fail('not_found'); end if;
  if v.status <> 'draft' then perform app.fail('agreement_locked'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if not exists (select 1 from public.profiles where id = v.user_id and active and app.is_customer_role(role)
                 and app.identity_ready(id)) then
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

create or replace function app.check_guard(p_guard text, p_app public.land_applications) returns void
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_key text; v_visit public.site_visits;
begin
  case p_guard
  when 'consent' then
    if not app.has_consent(p_app.owner_id) then perform app.fail('consent_required'); end if;
  when 'person_verified' then
    -- A phone number is enough; the owner's NID is one of the required papers. Nobody has to check them by hand.
    if not exists (select 1 from app.personal_data where user_id = p_app.owner_id and phone_hash is not null) then
      perform app.fail('phone_missing');
    end if;
  when 'form_complete' then
    v_key := app.form_problem(p_app.form_data, true);
    if v_key is not null then perform app.fail('form_incomplete', v_key); end if;
  when 'documents_complete' then
    select d.key into v_key from public.document_types d
    left join app.latest_documents(p_app.id) f on f.doc_type = d.key
    where (d.active and d.required and f.id is null) or f.review_status = 'problem' order by d.sort limit 1;
    if v_key is not null then perform app.fail('documents_missing', v_key); end if;
  when 'documents_accepted' then
    select d.key into v_key from public.document_types d
    left join app.latest_documents(p_app.id) f on f.doc_type = d.key
    where (d.active and d.required and f.id is null) or f.review_status <> 'accepted' order by d.sort limit 1;
    if v_key is not null then perform app.fail('documents_not_accepted', v_key); end if;
  when 'fees_settled' then
    if app.has_unpaid_fees(p_app.id) then perform app.fail('fees_unpaid'); end if;
  when 'visit_suitable', 'visit_unsuitable' then
    -- Only visits made since it last entered the visit stage count, so an old result
    -- cannot be reused. Extra stages between the visit and the decision are fine.
    select * into v_visit from public.site_visits
    where application_id = p_app.id and completed_at >= p_app.visit_stage_since order by completed_at desc limit 1;
    if v_visit.id is null then perform app.fail('visit_not_done'); end if;
    if v_visit.suitable <> (p_guard = 'visit_suitable') then perform app.fail('visit_result_mismatch'); end if;
  else
    perform app.fail('unknown_guard', p_guard);
  end case;
end $$;

-- Nobody checks an NID by hand now, so admins are no longer asked to.
create or replace function app.check_new_file() returns trigger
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
  end if;
  return new;
end $$;

create or replace function app.recheck_renamed_person() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if old.nid_verified_at is not null and (new.full_name, new.full_name_en) is distinct from (old.full_name, old.full_name_en) then
    new.nid_verified_at := null;
    new.nid_verified_by := null;
  end if;
  return new;
end $$;

-- Rules that config edits can never switch off. Approving no longer needs a site visit.
create or replace function app.protect_transition() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_from public.workflow_stages; v_to public.workflow_stages;
begin
  if tg_op = 'UPDATE' and not new.active then return new; end if;
  select * into v_from from public.workflow_stages where code = new.from_stage;
  select * into v_to from public.workflow_stages where code = new.to_stage;
  if v_from.module <> v_to.module or (new.active and not (v_from.active and v_to.active)) then
    perform app.fail('config_bad_stage');
  end if;
  if v_from.kind in ('approved','rejected') then perform app.fail('config_final_stage'); end if;
  if v_to.kind = 'draft' then perform app.fail('config_bad_stage'); end if;
  if v_to.kind in ('returned','rejected') and not new.requires_reason then
    perform app.fail('config_reason_needed');
  end if;
  -- A hard reject is for admins only. The one exception is a site that failed its visit.
  if v_to.kind = 'rejected' and new.actors <> array['super_admin'] and not (
       v_from.kind = 'visit' and 'visit_unsuitable' = any (new.guards) and not 'owner' = any (new.actors)) then
    perform app.fail('config_reject_admin_only');
  end if;
  -- Only the admin approves. A site visit is no longer needed: the admin decides from the papers.
  if v_to.kind = 'approved' and new.actors <> array['super_admin'] then
    perform app.fail('config_approve_admin_only');
  end if;
  if v_from.kind = 'draft' and not new.guards @> array['consent','person_verified','form_complete','documents_complete'] then
    perform app.fail('config_submit_guards');
  end if;
  return new;
end $$;

-- One step: approve or reject, from any stage before a decision. Applications already further along can still be decided.
update public.workflow_transitions set active = false
where action in ('start_review','papers_ok','return','reject_unsuitable');
update public.workflow_transitions set guards = '{}' where action = 'approve';
insert into public.workflow_transitions (action, from_stage, to_stage, label_bn, label_en, actors, requires_reason, guards, tone, sort)
select 'approve', s.code, 'approved', 'অনুমোদন করুন', 'Approve', array['super_admin'], false, '{}', 'primary', 10
from (values ('submitted'), ('document_review'), ('returned')) s(code)
where not exists (select 1 from public.workflow_transitions t where t.from_stage = s.code and t.action = 'approve');
