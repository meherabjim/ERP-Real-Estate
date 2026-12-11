-- Land and shares (offers, bookings, investment applications and the ownership ledger) are removed.
-- Selling land shares for a promised flat carries legal risk, users never saw it, and no offer was in use.
-- Land applications from landowners, projects, construction, flats and payments stay as they are.

drop trigger if exists settle_booking on public.payments;
drop trigger if exists close_booking_on_waive on public.payment_dues;
drop trigger if exists check_new_file on public.files;

drop function if exists public.list_offers();
drop function if exists public.save_offer(uuid, integer, jsonb);
drop function if exists app.save_any_offer(uuid, integer, jsonb);
drop function if exists public.record_offer_review(uuid, integer, text, text, date, text);
drop function if exists public.set_offer_status(uuid, integer, text);
drop function if exists public.book_offer(uuid, integer, integer, boolean, uuid);
drop function if exists public.apply_offer(uuid, integer, integer, boolean, text, uuid);
drop function if exists public.decide_booking(uuid, boolean, text);
drop function if exists public.cancel_booking(uuid);
drop function if exists app.settle_booking();
drop function if exists app.close_booking_on_waive();
drop function if exists app.check_new_file();

-- The daily job no longer releases bookings. It still sends payment reminders.
create or replace function public.run_daily_jobs() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare d record; v_sent integer := 0; v_kind text;
begin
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
  return jsonb_build_object('reminders', v_sent);
end $$;

create or replace function app.can_add_earlier_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind = 'soil_report' then exists (select 1 from public.soil_reports r
        where r.id = p_ref and r.signature_status = 'unsigned' and not r.archived and app.can_edit_report(r.id))
      -- Limits how much space one report can use.
      and (select count(*) from public.files f where f.kind = 'soil_report' and f.ref_id = p_ref) < 10
    else app.can_add_older_file(p_kind, p_ref) end
$$;

create or replace function app.can_read_earlier_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case p_kind when 'soil_report' then app.role() is not null and app.can_edit_report(p_ref)
                     else app.can_read_older_file(p_kind, p_ref) end
$$;

drop function if exists app.can_see_offer(uuid);
drop function if exists app.release_expired_bookings(uuid);
drop function if exists app.units_taken(uuid);

delete from public.files where kind in ('offer_photo', 'offer_legal');
alter table public.files drop constraint files_kind_check;
alter table public.files add constraint files_kind_check check (kind in
  ('application_doc','site_photo','nid','receipt','project_photo','soil_report','build_photo','build_receipt','bill_doc','agreement','unit_photo'));

-- The ledger refuses changes row by row, so its guard goes first.
drop trigger if exists ownership_append_only on public.ownership_ledger;
drop table public.ownership_ledger;
drop table public.offer_bookings;
drop table public.offers;
drop sequence if exists app.offer_seq;
drop sequence if exists app.booking_seq;

-- The website words about buying land and shares go. Text an admin has already changed is left alone.
delete from public.site_content where key in
  ('offers', 'no_offers', 'service_land', 'service_share', 'service_record', 'step_offer', 'step_book', 'step_record',
   'rule_lawyer', 'rule_booking', 'faq_booking', 'faq_late', 'faq_profit');
update public.site_content set title_bn = 'জমি থেকে ভবন, প্রতিটি প্রকল্প এক জায়গায়', title_en = 'From land to building, every project in one place',
  body_bn = 'চলমান ও শেষ হওয়া প্রকল্প, ফ্ল্যাট কেনা বা ভাড়া, জমির আবেদন আর পেমেন্ট, সব এখানে দেখুন।',
  body_en = 'See ongoing and finished projects, buy or rent a flat, apply with your land and pay, all here.'
  where key = 'hero' and title_en = 'Buy land and project shares with all the details';
update public.site_content set title_bn = 'যেভাবে ফ্ল্যাট কিনবেন', title_en = 'How to buy a flat' where key = 'steps' and title_en = 'How to buy';
update public.site_content set body_bn = 'চলমান, সামনে আসছে আর শেষ হওয়া প্রকল্প, কাজের অগ্রগতিসহ।', body_en = 'Ongoing, upcoming and finished projects, with their progress.'
  where key = 'projects' and body_en = 'Showing a project does not mean its shares are for sale. Sale offers are separate.';
update public.site_content set title_bn = 'আপনার জমিতে ভবন', title_en = 'Build on your land',
  body_bn = 'যৌথ উদ্যোগে ভবন করতে জমির কাগজসহ অনলাইনে আবেদন করুন, আর প্রতিটি ধাপ দেখুন।',
  body_en = 'Apply online with your land papers to build together, and follow every step.'
  where key = 'service_offer' and title_en = 'Offer your land';
update public.site_content set body_bn = 'না। এটি শুধু কোম্পানির ডিজিটাল রেকর্ড। ফ্ল্যাট বা জমির আইনি নিবন্ধন আলাদা করে করতে হবে।',
  body_en = 'No. It is only the company’s digital record. A flat or land must also be legally registered.'
  where key = 'faq_deed' and body_en = 'No. It is only the company’s digital record. Land or shares must also be legally registered.';
insert into public.site_content (key, section, icon, link, sort, title_bn, title_en, body_bn, body_en) values
  ('service_flat', 'service', 'home', '/flats', 10, 'ফ্ল্যাট কিনুন বা ভাড়া নিন', 'Buy or rent a flat',
   'প্রকল্পের খালি ফ্ল্যাট ও দোকান দেখে আবেদন করুন।', 'See the free flats and shops in each project, then apply.'),
  ('step_flat', 'step', 'search', '', 20, 'ফ্ল্যাট বাছুন', 'Choose a flat', 'প্রকল্প আর ফ্ল্যাটের তথ্য দেখুন', 'Check the project and the flat'),
  ('step_apply', 'step', 'document', '', 30, 'আবেদন করুন', 'Apply', 'আবেদনের সময় টাকা লাগে না', 'You pay nothing when you apply'),
  ('step_agreement', 'step', 'record', '', 50, 'চুক্তি ও রসিদ', 'Agreement and receipts', 'প্রতিটি জমার রসিদ পাবেন', 'You get a receipt for every payment'),
  ('rule_approval', 'rule', 'shield', '', 10, 'অনুমোদনের আগে টাকা নয়', 'No payment before approval',
   'আবেদন অনুমোদনের আগে কাউকে টাকা দেবেন না।', 'Do not pay anyone before your application is approved.'),
  ('faq_apply', 'faq', '', '', 10, 'ফ্ল্যাটের আবেদনে কি টাকা লাগে?', 'Do I pay when I apply for a flat?',
   'না। আবেদন অনুমোদনের পরে চুক্তি হয়, তারপর টাকা দিতে হয়।', 'No. The agreement is made after approval, and you pay after that.')
on conflict do nothing;

-- Online payment for investments no longer has anything to switch on.
delete from public.app_settings where key = 'investor_online_payments';
