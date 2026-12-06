-- Every customer can offer land, buy and make estimates. Admins can change the website's words
-- and pictures. Fees stay off until the company sets them.

-- Customers ------------------------------------------------------------------------------------

-- A customer is anyone who does not work for the company.
create function app.is_customer_role(p_role text) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(p_role not in ('super_admin', 'staff'), false)
$$;

-- Someone who may act as the owner: the customer, or the staff member who created their account.
create or replace function app.acts_as_owner(p_owner uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select (p_owner = auth.uid() and app.is_customer_role(app.role()) and app.has_module('land'))
      or (app.role() = 'staff' and app.can_manage_person(p_owner))
$$;

-- Staff may open the personal data of customers whose accounts they created. Admins may open anyone's.
create or replace function app.can_manage_person(p_user uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.role() = 'staff' and app.has_module('land') and exists (
    select 1 from public.profiles
    where id = p_user and app.is_customer_role(role) and created_by = auth.uid()))
$$;

-- Staff never process an application they wrote, one from a customer whose account they created,
-- or their own from before they joined the company.
create or replace function app.can_work_on(p_application uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.role() = 'staff' and app.has_module('land') and exists (
    select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
    where a.id = p_application and s.kind <> 'draft' and a.created_by <> auth.uid() and a.owner_id <> auth.uid()
      and not exists (select 1 from public.profiles o where o.id = a.owner_id and o.created_by = auth.uid())
      and (a.assigned_to = auth.uid() or (a.assigned_to is null and s.queue is not null and app.has_queue(s.queue)))))
$$;

-- People whose permissions an admin has set individually keep them.
update public.role_defaults
   set modules = (select array_agg(m order by n) from unnest(array['land','investment','construction','property']) with ordinality x(m, n)
                  where m = any (modules || array['land','investment','construction']))
 where role not in ('super_admin', 'staff');
-- A limit of 0 still applies to contractors, so every payment needs approval.
update public.role_defaults set can_pay_cash = true where role = 'contractor';
-- New accounts get this role. They can buy as well as offer land, so it is called "Customer".
update public.role_defaults set label_bn = 'গ্রাহক', label_en = 'Customer' where role = 'landowner';

-- Fees ---------------------------------------------------------------------------------------------

-- The starting amounts are not the company's, so nobody is charged until an admin sets
-- the real amounts and switches the fees on.
update public.payment_items set active = false;

-- The website's words ------------------------------------------------------------------------------

-- "page_text" rows are single headings and texts that always exist. The other sections are lists.
create table public.site_content (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  section text not null check (section in ('page_text','login_point','service','step','rule','faq')),
  title_bn text not null check (length(trim(title_bn)) between 1 and 160),
  title_en text not null check (length(trim(title_en)) between 1 and 160 and title_en !~ '[ঀ-৲৴-৿]'),
  body_bn text not null default '' check (length(body_bn) <= 800),
  body_en text not null default '' check (length(body_en) <= 800 and body_en !~ '[ঀ-৲৴-৿]'),
  icon text not null default '' check (icon ~ '^[a-z_]{0,30}$'),
  -- Only pages inside this website, so a saved link can never run code or lead somewhere else.
  link text not null default '' check (link ~ '^(/([a-z][a-z/_-]*([?][a-z]+=[a-z]+)?)?)?$' and length(link) <= 80),
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  -- Text in one language only would leave a gap in the other.
  check ((trim(body_bn) = '') = (trim(body_en) = '')),
  check (section <> 'page_text' or active)
);
create trigger touch before update on public.site_content for each row execute function app.touch();
create trigger audit after insert or update or delete on public.site_content for each row execute function app.audit();

-- A row cannot move to another section, because pages look for it in its own section.
create function app.protect_site_content() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if tg_op = 'INSERT' and new.section = 'page_text' and auth.uid() is not null then perform app.fail('access_denied'); end if;
  if tg_op = 'UPDATE' and (new.key, new.section) is distinct from (old.key, old.section) then perform app.fail('access_denied'); end if;
  return new;
end $$;
create trigger protect before insert or update on public.site_content for each row execute function app.protect_site_content();

insert into public.site_content (key, section, icon, link, sort, title_bn, title_en, body_bn, body_en) values
  ('hero', 'page_text', '', '', 10, 'জমি ও প্রকল্পের শেয়ার কিনুন, সব তথ্য দেখে', 'Buy land and project shares with all the details',
   'দাম, লোকেশন আর কতটা খালি আছে, আগে দেখে নিন। বুকিং থেকে মালিকানার রেকর্ড পর্যন্ত সব ধাপ অনলাইনে দেখা যায়।',
   'See the price, location and what is available first. Follow every step online, from booking to your ownership record.'),
  ('login', 'page_text', '', '', 20, 'জমি থেকে ভবন, সব হিসাব এক জায়গায়', 'From land to building, all in one place', '', ''),
  ('offers', 'page_text', '', '', 30, 'নতুন জমি ও শেয়ার', 'New land and shares',
   'এখন কী বিক্রি হচ্ছে, সামনে কী আসছে, আর কোথায়', 'What is for sale, what is coming and where'),
  ('no_offers', 'page_text', '', '', 40, 'এখন কোনো জমি বা শেয়ার বিক্রির জন্য নেই', 'There is no land or shares for sale right now',
   'আইনজীবীর যাচাইয়ের রেকর্ড থাকা নতুন অফার প্রকাশ হলে এখানে দেখা যাবে।', 'New offers with a recorded lawyer’s review will appear here once published.'),
  ('services', 'page_text', '', '', 50, 'আপনি যা করতে পারবেন', 'What you can do here', '', ''),
  ('steps', 'page_text', '', '', 60, 'যেভাবে কিনবেন', 'How to buy', '', ''),
  ('projects', 'page_text', '', '', 70, 'আমাদের প্রকল্প', 'Our projects',
   'প্রকল্প দেখানো মানেই শেয়ার বিক্রি নয়। বিক্রির অফার আলাদা থাকে।', 'Showing a project does not mean its shares are for sale. Sale offers are separate.'),
  ('rules', 'page_text', '', '', 80, 'আমাদের নিয়ম', 'Our rules', '', ''),
  ('faq', 'page_text', '', '', 90, 'সাধারণ প্রশ্ন', 'Common questions', '', ''),
  ('contact', 'page_text', '', '', 100, 'কিছু জানতে চান?', 'Have a question?', 'আমাদের সাথে সরাসরি কথা বলুন।', 'Talk to us directly.'),

  ('point_land', 'login_point', 'check', '', 10, 'জমির আবেদন', 'Land applications',
   'কাগজ জমা থেকে অনুমোদন পর্যন্ত সব ধাপ দেখুন', 'Follow every step, from documents to approval'),
  ('point_soil', 'login_point', 'soil', '', 20, 'মাটির রিপোর্ট ও এস্টিমেট', 'Soil reports and estimates',
   'গরমিল খুঁজুন, আর কী নিশ্চিত করা বাকি দেখুন', 'Find mismatches and see what still needs confirming'),
  ('point_payments', 'login_point', 'payment', '', 30, 'পেমেন্টের হিসাব', 'Payment records',
   'পাওনা, জমা ও রসিদ এক জায়গায়', 'Dues, payments and receipts in one place'),

  ('service_land', 'service', 'land', '/market?show=land', 10, 'জমি কিনুন', 'Buy land',
   'লোকেশন, দাম ও জমির পরিমাণ দেখে পুরো প্লট বুক করুন।', 'Check the location, price and size, then book a whole plot.'),
  ('service_share', 'service', 'share', '/market?show=share', 20, 'প্রকল্পের শেয়ার কিনুন', 'Buy project shares',
   'কয়টি শেয়ার খালি আছে দেখে আপনার সাধ্যমতো বুক করুন।', 'See how many shares are left, then book as many as you can afford.'),
  ('service_offer', 'service', 'document', '/applications', 30, 'আপনার জমি দিন', 'Offer your land',
   'কাগজসহ অনলাইনে আবেদন করুন, আর প্রতিটি ধাপ দেখুন।', 'Apply online with your documents and follow every step.'),
  ('service_estimate', 'service', 'estimate', '/estimates/new', 40, 'ভবনের এস্টিমেট', 'Building estimate',
   'মালামাল, শ্রমিক ও খরচের আনুমানিক হিসাব করুন।', 'Work out rough materials, labour and cost.'),
  ('service_payment', 'service', 'payment', '/payments', 50, 'পেমেন্ট ও রসিদ', 'Payments and receipts',
   'কত বাকি, কোন তারিখে দিতে হবে আর রসিদ, সব দেখুন।', 'See what you owe, when it is due and your receipts.'),
  ('service_record', 'service', 'record', '/portfolio', 60, 'মালিকানার রেকর্ড', 'Ownership records',
   'পুরো টাকা যাচাই হলে রেকর্ড যোগ হয়, প্রিন্টও করতে পারবেন।', 'Added once your full payment is confirmed. You can also print them.'),

  ('step_identity', 'step', 'person', '', 10, 'পরিচয় যাচাই', 'Identity check', 'ফোন ও NID যাচাই করান', 'Get your phone and NID verified'),
  ('step_offer', 'step', 'search', '', 20, 'অফার দেখুন', 'Check the offer', 'কাগজ নিজের আইনজীবীকে দেখান', 'Show the papers to your own lawyer'),
  ('step_book', 'step', 'shop', '', 30, 'বুকিং দিন', 'Book', 'বুকিংয়ের সময় টাকা লাগে না', 'You pay nothing when you book'),
  ('step_pay', 'step', 'payment', '', 40, 'অনুমোদনের পরে টাকা দিন', 'Pay after approval', 'নির্দিষ্ট দিনের মধ্যে জমা দিন', 'Pay within the days given'),
  ('step_record', 'step', 'record', '', 50, 'রেকর্ড পান', 'Get your record', 'পুরো টাকা যাচাই হলে যোগ হয়', 'Added after your full payment is confirmed'),

  ('rule_lawyer', 'rule', 'law', '', 10, 'আইনজীবীর যাচাই', 'Lawyer’s review',
   'আইনজীবীর যাচাইয়ের রেকর্ড ছাড়া ক্রেতারা কোনো অফার দেখতে পান না।', 'Buyers cannot see an offer without a recorded lawyer’s review.'),
  ('rule_booking', 'rule', 'shield', '', 20, 'বাড়তি বুকিং নয়', 'No overbooking',
   'মোট শেয়ারের চেয়ে বেশি বুকিং নেওয়া হয় না।', 'Bookings cannot go over the total number of shares.'),
  ('rule_money', 'rule', 'payment', '', 30, 'টাকার রেকর্ড', 'Payment records',
   'শেষ হওয়া পেমেন্টের রেকর্ড কেউ মুছতে পারেন না। টাকা ফেরতের রেকর্ড আলাদা থাকে।', 'Nobody can delete a finished payment. Refunds have their own record.'),

  ('faq_booking', 'faq', '', '', 10, 'বুকিং দিতে কি টাকা লাগে?', 'Do I pay when I book?',
   'না। বুকিং অনুমোদনের পরে টাকা দিতে হয়। তার আগে কাউকে টাকা দেবেন না।', 'No. You pay after your booking is approved. Do not pay anyone before that.'),
  ('faq_late', 'faq', '', '', 20, 'সময়মতো টাকা না দিলে কী হবে?', 'What if I do not pay in time?',
   'কোনো টাকা জমা না থাকলে বা অপেক্ষায় না থাকলে বুকিং বাতিল হয়ে যায়। কিছু টাকা দেওয়া থাকলে আমাদের টিম সিদ্ধান্ত জানাবে।',
   'If nothing has been paid or is waiting, the booking ends. If you have paid part of it, our team will tell you what happens next.'),
  ('faq_profit', 'faq', '', '', 30, 'লাভের কি কোনো নিশ্চয়তা আছে?', 'Is a profit guaranteed?',
   'না। কেনার আগে কাগজপত্র আর ঝুঁকি নিয়ে নিজের আইনজীবীর সাথে কথা বলুন।', 'No. Talk to your own lawyer about the papers and risks before buying.'),
  ('faq_deed', 'faq', '', '', 40, 'অ্যাপের রেকর্ড কি দলিল?', 'Is the record in the app a deed?',
   'না। এটি শুধু কোম্পানির ডিজিটাল রেকর্ড। জমি বা শেয়ারের আইনি নিবন্ধন আলাদা করে করতে হবে।',
   'No. It is only the company’s digital record. Land or shares must also be legally registered.');

alter table public.site_content enable row level security;
revoke all on public.site_content from public, anon, authenticated;
grant select on public.site_content to anon, authenticated;
grant insert, update on public.site_content to authenticated;
create policy read_visible on public.site_content for select to anon using (active);
create policy read_all on public.site_content for select to authenticated using (active or app.is_admin());
create policy admin_insert on public.site_content for insert to authenticated with check (app.is_admin());
create policy admin_update on public.site_content for update to authenticated using (app.is_admin()) with check (app.is_admin());

-- The website's pictures -----------------------------------------------------------------------------

-- site_images is small, so pages can check it often. The picture itself is in its own table and
-- is loaded only when its version is new. This also keeps pictures out of the audit log.
create table public.site_images (
  key text primary key check (key in ('logo','login_photo','home_photo','office_photo')),
  version uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now()
);
create table public.site_image_data (
  key text primary key references public.site_images (key) on delete cascade,
  version uuid not null,
  image text not null
);
create trigger touch before update on public.site_images for each row execute function app.touch();
create trigger audit after insert or update or delete on public.site_images for each row execute function app.audit();

alter table public.site_images enable row level security;
alter table public.site_image_data enable row level security;
revoke all on public.site_images, public.site_image_data from public, anon, authenticated;
grant select on public.site_images, public.site_image_data to anon, authenticated;
create policy read_all on public.site_images for select to anon, authenticated using (true);
create policy read_all on public.site_image_data for select to anon, authenticated using (true);

-- Saves a picture, or removes it so the built-in one is used again. Only real JPG, PNG and WebP
-- data is accepted. SVG is refused because it can contain code.
create function public.set_site_image(p_key text, p_image text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_version uuid := gen_random_uuid();
begin
  perform app.require_user();
  if not app.is_admin() then perform app.fail('access_denied'); end if;
  if p_image is null then
    delete from public.site_images where key = p_key;
    return;
  end if;
  if length(p_image) > 1400000 then perform app.fail('picture_size'); end if;
  if p_image !~ '^data:image/(jpeg;base64,/9j/|png;base64,iVBORw0KGgo|webp;base64,UklGR)[A-Za-z0-9+/]+={0,2}$' then
    perform app.fail('image_required');
  end if;
  insert into public.site_images (key, version) values (p_key, v_version)
    on conflict (key) do update set version = excluded.version;
  insert into public.site_image_data (key, version, image) values (p_key, v_version, p_image)
    on conflict (key) do update set version = excluded.version, image = excluded.image;
end $$;

revoke all on function app.is_customer_role(text), app.protect_site_content(), public.set_site_image(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.set_site_image(text, text) to authenticated;
