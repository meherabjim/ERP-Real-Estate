-- Company details for the website, and names and project text in both languages.

-- Company details ---------------------------------------------------------------------------
-- Shown in the header and footer, including on the login page. Empty values are not shown,
-- so the site never displays made-up contact details.

create table public.company_profile (
  key text primary key default 'main' check (key = 'main'),
  name_bn text not null default '' check (length(name_bn) <= 80),
  name_en text not null default '' check (length(name_en) <= 80),
  about_bn text not null default '' check (length(about_bn) <= 600),
  about_en text not null default '' check (length(about_en) <= 600),
  address_bn text not null default '' check (length(address_bn) <= 300),
  address_en text not null default '' check (length(address_en) <= 300),
  hours_bn text not null default '' check (length(hours_bn) <= 160),
  hours_en text not null default '' check (length(hours_en) <= 160),
  phone text not null default '' check (phone ~ '^(\+?[0-9][0-9 -]{5,19})?$'),
  email text not null default '' check (email ~ '^([^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+)?$'),
  -- Only https links, so a saved link can never run code.
  facebook_url text not null default '' check (facebook_url ~ '^(https://[^\s<>"]+)?$' and length(facebook_url) <= 300),
  updated_at timestamptz not null default now()
);
insert into public.company_profile default values;

alter table public.company_profile enable row level security;
revoke all on public.company_profile from public, anon, authenticated;
grant select on public.company_profile to anon, authenticated;
grant update on public.company_profile to authenticated;
create policy read_all on public.company_profile for select to anon, authenticated using (true);
create policy admin_update on public.company_profile for update to authenticated
  using (app.is_admin()) with check (app.is_admin());
create trigger touch before update on public.company_profile for each row execute function app.touch();
create trigger audit after insert or update or delete on public.company_profile for each row execute function app.audit();

-- People's names in English --------------------------------------------------------------------
-- full_name is the name in Bangla, or the only name if there is no English one.

alter table public.profiles add column full_name_en text not null default '' check (length(full_name_en) <= 120);

create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  insert into public.profiles (id, full_name, full_name_en, activated_at)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
          left(coalesce(new.raw_user_meta_data ->> 'full_name_en', ''), 120), now());
  return new;
end $$;

-- A checked NID belongs to the name it was checked with, so any name change needs a new check.
create function app.recheck_renamed_person() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if old.nid_verified_at is not null and (new.full_name, new.full_name_en) is distinct from (old.full_name, old.full_name_en) then
    new.nid_verified_at := null;
    new.nid_verified_by := null;
    perform app.notify_admins('identity_review', 'নাম বদলেছে, NID আবার যাচাই করতে হবে', 'A name changed, so the NID must be checked again', '/people');
  end if;
  return new;
end $$;
create trigger recheck_renamed_person before update of full_name, full_name_en on public.profiles
  for each row execute function app.recheck_renamed_person();

-- Saves the English name with the other details. save_personal_data() does all the access checks.
-- An empty English name keeps the saved one, like the other boxes.
create function public.save_my_details(p_user uuid, p_full_name text, p_full_name_en text, p_phone text, p_nid text, p_bank text)
returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_en text := trim(coalesce(p_full_name_en, ''));
begin
  perform public.save_personal_data(p_user, p_full_name, p_phone, p_nid, p_bank);
  if v_en = '' then return; end if;
  if length(v_en) > 120 then perform app.fail('too_long'); end if;
  if v_en ~ '[ঀ-৿]' then perform app.fail('english_name'); end if;
  update public.profiles set full_name_en = v_en where id = p_user and full_name_en <> v_en;
end $$;

-- Projects in both languages --------------------------------------------------------------------

alter table public.projects
  add column name_en text not null default '' check (length(name_en) <= 160),
  add column location_en text not null default '',
  add column description_en text not null default '';

-- Text that people outside the company see must be in both languages.
create or replace function app.check_publishable(p_project uuid) returns void
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.projects;
begin
  select * into v from public.projects where id = p_project;
  if trim(v.location) = '' or trim(v.description) = '' or trim(v.name_en) = '' or trim(v.location_en) = ''
     or trim(v.description_en) = '' or v.latitude is null or v.longitude is null then
    perform app.fail('project_incomplete');
  end if;
  if not exists (select 1 from public.files where kind = 'project_photo' and ref_id = p_project) then
    perform app.fail('photo_required');
  end if;
  if not exists (select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
                 where a.project_id = p_project and s.kind = 'approved') then
    perform app.fail('project_needs_land');
  end if;
end $$;

-- A project already published without English text is hidden until an admin adds it.
update public.projects set published = false where published and (name_en = '' or location_en = '' or description_en = '');

-- link_application_project() calls this with the first six values, so the rest have defaults.
drop function public.save_project(uuid, text, text, text, numeric, numeric);
create function public.save_project(p_id uuid, p_name text, p_location text, p_description text,
  p_latitude numeric, p_longitude numeric, p_name_en text default '', p_location_en text default '',
  p_description_en text default '') returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v_id uuid := p_id;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then perform app.fail('name_required'); end if;
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then perform app.fail('invalid_gps'); end if;
  if v_id is null then
    insert into public.projects (name, location, description, name_en, location_en, description_en, latitude, longitude, created_by)
    values (trim(p_name), trim(coalesce(p_location, '')), trim(coalesce(p_description, '')), trim(coalesce(p_name_en, '')),
            trim(coalesce(p_location_en, '')), trim(coalesce(p_description_en, '')), p_latitude, p_longitude, v_me)
    returning id into v_id;
  else
    update public.projects set name = trim(p_name), location = trim(coalesce(p_location, '')),
      description = trim(coalesce(p_description, '')), name_en = trim(coalesce(p_name_en, '')),
      location_en = trim(coalesce(p_location_en, '')), description_en = trim(coalesce(p_description_en, '')),
      latitude = p_latitude, longitude = p_longitude
    where id = v_id;
    if not found then perform app.fail('not_found'); end if;
    -- A published project must stay complete.
    if (select published from public.projects where id = v_id) then perform app.check_publishable(v_id); end if;
  end if;
  return v_id;
end $$;

-- Soil reports in both languages ------------------------------------------------------------------

alter table public.soil_reports add column title_en text not null default '' check (length(title_en) <= 160);
alter table public.soil_questions
  add column question_en text not null default '' check (length(question_en) <= 1000),
  add column answer_en text not null default '' check (length(answer_en) <= 1000);

-- Saves the English title in the same step as the rest of the report.
create function public.save_soil_report_both(p_id uuid, p_revision integer, p_doc jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_id uuid := public.save_soil_report(p_id, p_revision, p_doc);
begin
  update public.soil_reports set title_en = left(trim(coalesce(p_doc ->> 'title_en', '')), 160) where id = v_id;
  return v_id;
end $$;

drop function public.add_soil_question(uuid, text);
create function public.add_soil_question(p_report uuid, p_question text, p_question_en text default '') returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.lock_open_report(p_report);
  if length(trim(coalesce(p_question, ''))) not between 5 and 1000 or length(coalesce(p_question_en, '')) > 1000 then
    perform app.fail('question_required');
  end if;
  insert into public.soil_questions (report_id, question, question_en)
  values (p_report, trim(p_question), trim(coalesce(p_question_en, '')));
end $$;

drop function public.answer_soil_question(uuid, text);
create function public.answer_soil_question(p_id uuid, p_answer text, p_answer_en text default '') returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v_report uuid;
begin
  select report_id into v_report from public.soil_questions where id = p_id;
  if v_report is null then perform app.fail('not_found'); end if;
  perform app.lock_open_report(v_report);
  if length(trim(coalesce(p_answer, ''))) not between 3 and 1000 or length(coalesce(p_answer_en, '')) > 1000 then
    perform app.fail('reason_required');
  end if;
  update public.soil_questions set answer = trim(p_answer), answer_en = trim(coalesce(p_answer_en, '')),
    answered_by = v_me, answered_at = now()
  where id = p_id and answer is null;
  if not found then perform app.fail('append_only'); end if;
end $$;

-- Adds a report from a file with its questions. If any part is refused, nothing is saved.
create function public.import_soil_report(p_project uuid, p_doc jsonb, p_questions jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_id uuid; q jsonb;
begin
  if jsonb_typeof(p_doc) is distinct from 'object' or jsonb_typeof(p_questions) is distinct from 'array'
     or jsonb_array_length(p_questions) > 200 then
    perform app.fail('soil_file_wrong');
  end if;
  v_id := public.save_soil_report_both(null, null, p_doc || jsonb_build_object('project_id', p_project));
  for q in select * from jsonb_array_elements(p_questions) loop
    perform public.add_soil_question(v_id, q ->> 'question', q ->> 'question_en');
  end loop;
  return v_id;
end $$;

-- Access --------------------------------------------------------------------------------------------

revoke all on function
  app.recheck_renamed_person(),
  public.save_my_details(uuid, text, text, text, text, text),
  public.save_project(uuid, text, text, text, numeric, numeric, text, text, text),
  public.save_soil_report_both(uuid, integer, jsonb), public.import_soil_report(uuid, jsonb, jsonb),
  public.add_soil_question(uuid, text, text), public.answer_soil_question(uuid, text, text)
from public, anon, authenticated, service_role;
grant execute on function
  public.save_my_details(uuid, text, text, text, text, text),
  public.save_project(uuid, text, text, text, numeric, numeric, text, text, text),
  public.save_soil_report_both(uuid, integer, jsonb), public.import_soil_report(uuid, jsonb, jsonb),
  public.add_soil_question(uuid, text, text), public.answer_soil_question(uuid, text, text)
to authenticated;
