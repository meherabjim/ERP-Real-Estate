-- Phase 0 config engine and Phase 1 land management.

-- Config engine -----------------------------------------------------------------------
-- A Super Admin edits these tables in the app. Rows are switched off, never deleted,
-- so old records always keep their meaning.

create table public.workflow_stages (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,40}$'),
  module text not null default 'land' check (module in ('land','investment','construction','property')),
  label_bn text not null,
  label_en text not null,
  -- The meaning of a stage. The rules use this, so labels and codes can be anything.
  kind text not null default 'other'
    check (kind in ('draft','review','returned','visit','approved','rejected','other')),
  -- The staff queue that works on applications in this stage.
  queue text check (queue in ('new_applications','document_review','site_visit')),
  owner_can_edit boolean not null default false,
  sla_days integer check (sla_days between 1 and 365),
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  check (not owner_can_edit or kind in ('draft','returned'))
);
-- Each module has exactly one start stage, one approved stage and one rejected stage.
create unique index on public.workflow_stages (module, kind) where kind in ('draft','approved','rejected');

create table public.workflow_transitions (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action ~ '^[a-z][a-z0-9_]{1,40}$'),
  from_stage text not null references public.workflow_stages (code),
  to_stage text not null references public.workflow_stages (code),
  label_bn text not null,
  label_en text not null,
  -- Who may do it. 'owner' includes staff acting for a landowner they created.
  actors text[] not null check (cardinality(actors) > 0 and actors <@ array['owner','staff','super_admin']),
  requires_reason boolean not null default false,
  -- Conditions that must be met first. app.check_guard() explains each one.
  guards text[] not null default '{}' check (guards <@ array[
    'consent','person_verified','form_complete','documents_complete','documents_accepted',
    'fees_settled','visit_suitable','visit_unsuitable']),
  tone text not null default 'primary' check (tone in ('primary','neutral','danger')),
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (from_stage, action),
  check (from_stage <> to_stage)
);

create table public.form_fields (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  module text not null default 'land' check (module = 'land'),
  label_bn text not null,
  label_en text not null,
  type text not null check (type in ('text','textarea','number','date','select','checkbox')),
  options jsonb not null default '[]' check (jsonb_typeof(options) = 'array'), -- [{"value","bn","en"}]
  required boolean not null default false,
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.document_types (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  module text not null default 'land' check (module = 'land'),
  label_bn text not null,
  label_en text not null,
  required boolean not null default false,
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.checklist_items (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  module text not null default 'land' check (module = 'land'),
  label_bn text not null,
  label_en text not null,
  type text not null check (type in ('yes_no','text','number')),
  required boolean not null default false,
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.payment_items (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  module text not null check (module in ('land','investment','construction','property')),
  label_bn text not null,
  label_en text not null,
  amount numeric(14,2) not null check (amount > 0),
  -- The fee is added automatically when an application enters this stage.
  charge_on_stage text references public.workflow_stages (code),
  -- If TRUE, the 'fees_settled' condition waits for this fee.
  required boolean not null default true,
  due_days integer not null default 7 check (due_days between 0 and 365),
  source text not null default '',
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Used by the estimator in Phase 2. Editable now, with a source and a last-updated date.
create table public.rates (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label_bn text not null,
  label_en text not null,
  unit text not null,
  value numeric(14,3) not null check (value >= 0),
  status text not null default 'example' check (status in ('example','confirmed')),
  source text not null,
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.crew_templates (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label_bn text not null,
  label_en text not null,
  mistri integer not null check (mistri >= 0),
  helpers integer not null check (helpers >= 0),
  daily_output numeric(12,3) not null check (daily_output > 0),
  unit text not null,
  status text not null default 'assumed' check (status in ('assumed','confirmed')),
  source text not null,
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Rules that config edits can never switch off.
create function app.protect_transition() returns trigger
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
  if v_to.kind = 'approved' and ('owner' = any (new.actors) or not 'visit_suitable' = any (new.guards)) then
    perform app.fail('config_approval_needs_visit');
  end if;
  if v_from.kind = 'draft' and not new.guards @> array['consent','person_verified','form_complete','documents_complete'] then
    perform app.fail('config_submit_guards');
  end if;
  return new;
end $$;
create trigger protect_transition before insert or update on public.workflow_transitions
  for each row execute function app.protect_transition();

-- A stage keeps its meaning, and cannot be switched off while anything still uses it.
create function app.protect_stage() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if (new.code, new.module, new.kind) is distinct from (old.code, old.module, old.kind) then
    perform app.fail('config_key_locked');
  end if;
  if old.active and not new.active and (
       exists (select 1 from public.land_applications where stage = old.code)
       or exists (select 1 from public.workflow_transitions where active and old.code in (from_stage, to_stage))
       or old.kind in ('draft','approved','rejected')) then
    perform app.fail('config_stage_in_use');
  end if;
  return new;
end $$;
create trigger protect_stage before update on public.workflow_stages
  for each row execute function app.protect_stage();

-- Codes and keys are stored on records, so they cannot change.
create function app.lock_key() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if to_jsonb(new) -> tg_argv[0] is distinct from to_jsonb(old) -> tg_argv[0] then perform app.fail('config_key_locked'); end if;
  return new;
end $$;
create trigger lock_key before update on public.form_fields for each row execute function app.lock_key('key');
create trigger lock_key before update on public.document_types for each row execute function app.lock_key('key');
create trigger lock_key before update on public.checklist_items for each row execute function app.lock_key('key');
create trigger lock_key before update on public.payment_items for each row execute function app.lock_key('key');
create trigger lock_key before update on public.rates for each row execute function app.lock_key('key');
create trigger lock_key before update on public.crew_templates for each row execute function app.lock_key('key');
create trigger lock_key before update on public.app_settings for each row execute function app.lock_key('key');

-- Projects ---------------------------------------------------------------------------

create sequence app.project_seq;
create sequence app.application_seq;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default 'PRJ-' || lpad(nextval('app.project_seq')::text, 4, '0'),
  name text not null check (length(trim(name)) between 2 and 160),
  location text not null default '',
  description text not null default '',
  latitude numeric(9,6) check (latitude between -90 and 90),
  longitude numeric(9,6) check (longitude between -180 and 180),
  published boolean not null default false,
  published_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Links investors, contractors and tenants to a project. In Phase 1 this only holds demo
-- records. Phases 2 to 4 replace it with full records.
create table public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  user_id uuid not null references public.profiles (id),
  relation text not null check (relation in ('investor','contractor','tenant')),
  note_bn text not null default '',
  note_en text not null default '',
  created_at timestamptz not null default now(),
  unique (project_id, user_id, relation)
);

-- Land applications ----------------------------------------------------------------------

create table public.land_applications (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'LA-' || lpad(nextval('app.application_seq')::text, 5, '0'),
  owner_id uuid not null references public.profiles (id),
  created_by uuid not null references public.profiles (id),
  stage text not null references public.workflow_stages (code),
  stage_since timestamptz not null default now(),
  form_data jsonb not null default '{}',
  assigned_to uuid references public.profiles (id),
  return_count integer not null default 0,
  status_reason text not null default '',  -- why it was last returned or rejected
  visit_at timestamptz,
  visit_stage_since timestamptz,  -- when it last entered the site visit stage
  project_id uuid references public.projects (id),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.land_applications (owner_id);
create index on public.land_applications (stage);

-- The full history. Rows are only ever added.
create table public.application_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.land_applications (id),
  at timestamptz not null default now(),
  actor uuid references public.profiles (id),
  actor_name text not null,
  on_behalf boolean not null default false,
  action text not null,
  from_stage text,
  to_stage text,
  reason text not null default '',
  -- What the form and documents looked like at that moment.
  snapshot jsonb
);
create index on public.application_events (application_id, id);
create trigger events_append_only before update or delete or truncate on public.application_events
  for each statement execute function app.block_change();

create table public.site_visits (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.land_applications (id),
  scheduled_at timestamptz not null,
  completed_at timestamptz,
  visitor uuid references public.profiles (id),
  checklist jsonb not null default '{}',
  latitude numeric(9,6) check (latitude between -90 and 90),
  longitude numeric(9,6) check (longitude between -180 and 180),
  score integer check (score between 0 and 100),
  suitable boolean,
  notes text not null default '' check (length(notes) <= 2000),
  created_at timestamptz not null default now(),
  check (completed_at is null or (visitor is not null and suitable is not null and score is not null
         and latitude is not null and longitude is not null))
);
create unique index on public.site_visits (application_id) where completed_at is null;

create function app.protect_visit() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if old.completed_at is not null then perform app.fail('append_only'); end if;
  return new;
end $$;
create trigger protect_visit before update on public.site_visits for each row execute function app.protect_visit();

-- Who may see and work on an application -------------------------------------------------------

-- Someone who may act as the owner: the landowner, or the staff member who created their account.
create function app.acts_as_owner(p_owner uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select (p_owner = auth.uid() and app.role() = 'landowner' and app.has_module('land'))
      or (app.role() = 'staff' and app.can_manage_person(p_owner))
$$;

-- Staff work on applications assigned to them, or unassigned ones in their queues. They never
-- process an application they wrote, or one from a landowner they created.
create function app.can_work_on(p_application uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.role() = 'staff' and app.has_module('land') and exists (
    select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
    where a.id = p_application and s.kind <> 'draft' and a.created_by <> auth.uid()
      and not app.can_manage_person(a.owner_id)
      and (a.assigned_to = auth.uid() or (a.assigned_to is null and s.queue is not null and app.has_queue(s.queue)))))
$$;

create function app.can_see_application(p_application uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from public.land_applications a where a.id = p_application
                 and (app.acts_as_owner(a.owner_id) or app.can_work_on(a.id)))
$$;

create function app.can_see_project(p_project uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.role() is not null and exists (
    select 1 from public.projects p where p.id = p_project and (
      p.published
      or exists (select 1 from public.project_members m where m.project_id = p.id and m.user_id = auth.uid())
      or exists (select 1 from public.land_applications a where a.project_id = p.id and a.owner_id = auth.uid()))))
$$;

-- Files ------------------------------------------------------------------------------------
-- Files are in the private bucket 'documents' under the path kind/ref_id/random-name.
-- Opening a file always goes through open_file(), which logs it and allows the download
-- for two minutes.

create table public.files (
  id uuid primary key default gen_random_uuid(),
  path text not null unique,
  kind text not null check (kind in ('application_doc','site_photo','nid','receipt','project_photo')),
  ref_id uuid not null,         -- the application, user, payment or project
  doc_type text references public.document_types (key),
  version integer not null default 1,
  name text not null check (length(name) between 1 and 200),
  mime text not null,
  size integer not null,
  review_status text not null default 'pending' check (review_status in ('pending','accepted','problem')),
  review_note text not null default '',
  reviewed_by uuid references public.profiles (id),
  uploaded_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check ((kind = 'application_doc') = (doc_type is not null)),
  check (review_status <> 'problem' or review_note <> '')
);
create unique index on public.files (ref_id, doc_type, version) where kind = 'application_doc';
create index on public.files (kind, ref_id);

create table public.file_access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  viewer uuid not null,
  file_id uuid not null references public.files (id),
  path text not null,
  expires_at timestamptz not null
);
create index on public.file_access_log (path, viewer);
create trigger file_log_append_only before update or delete or truncate on public.file_access_log
  for each statement execute function app.block_change();

-- The newest version of each document in an application.
create function app.latest_documents(p_application uuid) returns setof public.files
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select distinct on (doc_type) * from public.files
  where kind = 'application_doc' and ref_id = p_application order by doc_type, version desc
$$;

-- Workflow conditions -------------------------------------------------------------------------

create function app.is_date(p text) returns boolean
language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  return to_char(p::date, 'YYYY-MM-DD') = p;
exception when others then
  return false;
end $$;

-- Checks form values against the configured fields. Returns the key of the first problem, or NULL.
create function app.form_problem(p_form jsonb, p_complete boolean) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare f public.form_fields; v jsonb; v_key text; v_text text;
begin
  if p_form is null or jsonb_typeof(p_form) <> 'object' then return 'form'; end if;
  -- A field that was switched off later keeps its old value, so any known key is fine.
  select k into v_key from jsonb_object_keys(p_form) k
  where not exists (select 1 from public.form_fields where key = k) limit 1;
  if v_key is not null then return v_key; end if;
  for f in select * from public.form_fields where active order by sort loop
    v := p_form -> f.key;
    v_text := trim(coalesce(p_form ->> f.key, ''));
    if v is null or v = 'null'::jsonb or v_text = '' or (f.type = 'checkbox' and v = 'false'::jsonb) then
      if p_complete and f.required then return f.key; end if;
      if v is not null and v <> 'null'::jsonb and jsonb_typeof(v) not in ('string','boolean') then return f.key; end if;
      continue;
    end if;
    if f.type = 'number' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 then return f.key; end if;
    elsif f.type = 'checkbox' then
      if jsonb_typeof(v) <> 'boolean' then return f.key; end if;
    elsif jsonb_typeof(v) <> 'string' or length(v_text) > 2000 then
      return f.key;
    elsif f.type = 'date' and (v_text !~ '^\d{4}-\d{2}-\d{2}$' or not app.is_date(v_text)) then
      return f.key;
    elsif f.type = 'select' and not exists (select 1 from jsonb_array_elements(f.options) o where o ->> 'value' = v_text) then
      return f.key;
    end if;
  end loop;
  return null;
end $$;

-- Fails with a clear code if the condition is not met.
create function app.check_guard(p_guard text, p_app public.land_applications) returns void
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_key text; v_owner public.profiles; v_visit public.site_visits;
begin
  case p_guard
  when 'consent' then
    if not app.has_consent(p_app.owner_id) then perform app.fail('consent_required'); end if;
  when 'person_verified' then
    -- A staff-created landowner needs a verified phone and NID before anything is submitted.
    select * into v_owner from public.profiles where id = p_app.owner_id;
    if v_owner.created_by is not null and (v_owner.phone_verified_at is null or v_owner.nid_verified_at is null) then
      perform app.fail('person_not_verified');
    end if;
    if coalesce(app.setting('self_submit_needs_phone'), 'false'::jsonb) = 'true'::jsonb and v_owner.phone_verified_at is null then
      perform app.fail('phone_not_verified');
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

create function app.add_event(p_app uuid, p_action text, p_from text, p_to text, p_reason text, p_snapshot jsonb default null)
returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  insert into public.application_events (application_id, actor, actor_name, on_behalf, action, from_stage, to_stage, reason, snapshot)
  select p_app, auth.uid(), coalesce(p.full_name, 'system'),
         a.owner_id <> auth.uid() and p.role = 'staff' and app.can_manage_person(a.owner_id),
         p_action, p_from, p_to, coalesce(p_reason, ''), p_snapshot
  from public.land_applications a left join public.profiles p on p.id = auth.uid() where a.id = p_app
$$;

-- Application functions ------------------------------------------------------------------------

-- Creates a draft, or updates one while the owner may edit it.
create function public.save_application(p_id uuid, p_owner uuid, p_form jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v_app public.land_applications;
  v_key text := app.form_problem(p_form, false);
begin
  if v_key is not null then perform app.fail('form_invalid', v_key); end if;
  if p_id is null then
    if not app.acts_as_owner(p_owner) then perform app.fail('access_denied'); end if;
    -- People give consent before anything about their land is stored. For a staff-created
    -- landowner, the phone code step records it.
    if not app.has_consent(p_owner) then perform app.fail('consent_required'); end if;
    insert into public.land_applications (owner_id, created_by, stage, form_data)
    select p_owner, v_me, code, p_form from public.workflow_stages where module = 'land' and kind = 'draft'
    returning * into v_app;
    perform app.add_event(v_app.id, 'create', null, v_app.stage, '');
    return v_app.id;
  end if;
  select * into v_app from public.land_applications where id = p_id for update;
  if v_app.id is null or not app.acts_as_owner(v_app.owner_id) then perform app.fail('not_found'); end if;
  if not (select owner_can_edit from public.workflow_stages where code = v_app.stage) then
    perform app.fail('not_editable');
  end if;
  update public.land_applications set form_data = p_form where id = p_id;
  return p_id;
end $$;

-- The actions the current user may take now. Conditions are checked when the action runs.
create function public.available_actions(p_id uuid)
returns table (action text, label_bn text, label_en text, requires_reason boolean, tone text, to_stage text)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select t.action, t.label_bn, t.label_en, t.requires_reason, t.tone, t.to_stage
  from public.land_applications a
  join public.workflow_transitions t on t.from_stage = a.stage and t.active
  where a.id = p_id and (
    ('owner' = any (t.actors) and app.acts_as_owner(a.owner_id))
    or ('staff' = any (t.actors) and app.role() = 'staff' and app.can_work_on(a.id))
    or ('super_admin' = any (t.actors) and app.is_admin()))
  order by t.sort
$$;

create function public.transition_application(p_id uuid, p_action text, p_reason text default '') returns text
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_app public.land_applications;
  v_t public.workflow_transitions;
  v_from public.workflow_stages;
  v_to public.workflow_stages;
  v_guard text;
  v_reason text := trim(coalesce(p_reason, ''));
  v_snapshot jsonb;
  v_staff uuid;
begin
  perform app.require_user();
  select * into v_app from public.land_applications where id = p_id for update;
  if v_app.id is null or not app.can_see_application(p_id) then perform app.fail('not_found'); end if;
  if not exists (select 1 from public.available_actions(p_id) where action = p_action) then
    perform app.fail('action_not_allowed');
  end if;
  select * into v_t from public.workflow_transitions where from_stage = v_app.stage and action = p_action and active;
  select * into v_from from public.workflow_stages where code = v_t.from_stage;
  select * into v_to from public.workflow_stages where code = v_t.to_stage;
  if v_t.requires_reason and length(v_reason) < 3 then perform app.fail('reason_required'); end if;
  if length(v_reason) > 1000 then perform app.fail('too_long'); end if;
  foreach v_guard in array v_t.guards loop
    perform app.check_guard(v_guard, v_app);
  end loop;

  -- When the owner submits, keep a copy of exactly what they sent.
  if v_from.owner_can_edit then
    v_snapshot := jsonb_build_object('form', v_app.form_data, 'documents', coalesce((
      select jsonb_agg(jsonb_build_object('type', doc_type, 'file_id', id, 'version', version, 'name', name))
      from app.latest_documents(p_id)), '[]'::jsonb));
  end if;

  update public.land_applications set
    stage = v_to.code,
    stage_since = now(),
    assigned_to = case when v_to.queue is distinct from v_from.queue then null else assigned_to end,
    return_count = return_count + (v_to.kind = 'returned')::int,
    status_reason = case when v_to.kind in ('returned','rejected') then v_reason else '' end,
    submitted_at = case when v_from.kind = 'draft' then now() else submitted_at end,
    visit_at = case when v_to.kind = 'visit' then null else visit_at end,
    visit_stage_since = case when v_to.kind = 'visit' then now() else visit_stage_since end
  where id = p_id;
  -- A visit that was planned but never made is cancelled when the application moves on.
  delete from public.site_visits where application_id = p_id and completed_at is null;
  perform app.add_event(p_id, p_action, v_from.code, v_to.code, v_reason, v_snapshot);
  perform app.charge_fees(p_id, v_to.code);

  perform app.notify(v_app.owner_id, 'application_' || v_to.kind,
    v_app.ref_no || ': ' || v_to.label_bn, v_app.ref_no || ': ' || v_to.label_en, '/applications/' || p_id);
  if v_to.queue is not null then
    for v_staff in select id from public.profiles where role = 'staff' and active and v_to.queue = any (queues) loop
      perform app.notify(v_staff, 'queue_' || v_to.queue, 'নতুন কাজ: ' || v_app.ref_no, 'New work: ' || v_app.ref_no, '/applications/' || p_id);
    end loop;
  end if;
  return v_to.code;
end $$;

-- Staff take an unassigned application. An admin can assign it to any active staff member.
create function public.assign_application(p_id uuid, p_staff uuid default null) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v_app public.land_applications; v_target uuid := coalesce(p_staff, v_me);
begin
  select * into v_app from public.land_applications where id = p_id for update;
  if v_app.id is null or not app.can_work_on(p_id) then perform app.fail('access_denied'); end if;
  if not app.is_admin() and (v_target <> v_me or v_app.assigned_to is not null) then perform app.fail('access_denied'); end if;
  if not exists (
    select 1 from public.profiles p cross join lateral app.permissions(p.id) x
    where p.id = v_target and p.role = 'staff' and p.active and 'land' = any (x.modules)
      and p.id <> v_app.created_by
      and not exists (select 1 from public.profiles o where o.id = v_app.owner_id and o.created_by = p.id)) then
    perform app.fail('cannot_assign');
  end if;
  update public.land_applications set assigned_to = v_target where id = p_id;
  if v_target <> v_me then
    perform app.notify(v_target, 'assigned', 'আপনাকে কাজ দেওয়া হয়েছে: ' || v_app.ref_no, 'Assigned to you: ' || v_app.ref_no, '/applications/' || p_id);
  end if;
end $$;

create function public.review_document(p_file uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v_file public.files; v_kind text; v_note text := trim(coalesce(p_note, ''));
begin
  select * into v_file from public.files where id = p_file and kind = 'application_doc' for update;
  if v_file.id is null or not app.can_work_on(v_file.ref_id) then perform app.fail('access_denied'); end if;
  -- Locking the application stops it moving to another stage during the review.
  select s.kind into v_kind from public.land_applications a join public.workflow_stages s on s.code = a.stage
  where a.id = v_file.ref_id for update of a;
  if v_kind <> 'review' then perform app.fail('not_in_review'); end if;
  if p_status not in ('accepted','problem') then perform app.fail('invalid_value'); end if;
  if p_status = 'problem' and length(v_note) < 3 then perform app.fail('reason_required'); end if;
  if not exists (select 1 from app.latest_documents(v_file.ref_id) where id = p_file) then perform app.fail('old_version'); end if;
  update public.files set review_status = p_status, review_note = v_note, reviewed_by = v_me where id = p_file;
end $$;

-- Site visits ------------------------------------------------------------------------------------

create function app.lock_visit_application(p_id uuid) returns public.land_applications
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_app public.land_applications;
begin
  perform app.require_user();
  select * into v_app from public.land_applications where id = p_id for update;
  if v_app.id is null or not app.can_work_on(p_id) then perform app.fail('access_denied'); end if;
  if (select kind from public.workflow_stages where code = v_app.stage) <> 'visit' then perform app.fail('not_in_visit'); end if;
  return v_app;
end $$;

create function public.schedule_visit(p_id uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_app public.land_applications := app.lock_visit_application(p_id);
begin
  if p_at is null or p_at < now() - interval '1 day' then perform app.fail('invalid_date'); end if;
  insert into public.site_visits (application_id, scheduled_at) values (p_id, p_at)
  on conflict (application_id) where completed_at is null do update set scheduled_at = excluded.scheduled_at;
  update public.land_applications set visit_at = p_at where id = p_id;
  perform app.add_event(p_id, 'visit_scheduled', null, null, to_char(p_at at time zone 'Asia/Dhaka', 'DD/MM/YYYY HH24:MI'));
  perform app.notify(v_app.owner_id, 'visit_scheduled',
    v_app.ref_no || ': সাইট পরিদর্শন ' || to_char(p_at at time zone 'Asia/Dhaka', 'DD/MM/YYYY HH24:MI'),
    v_app.ref_no || ': site visit on ' || to_char(p_at at time zone 'Asia/Dhaka', 'DD/MM/YYYY HH24:MI'),
    '/applications/' || p_id);
end $$;

-- Saves the visit result. It needs every required checklist item, the GPS position and a photo.
create function public.complete_visit(p_id uuid, p_checklist jsonb, p_latitude numeric, p_longitude numeric,
  p_score integer, p_suitable boolean, p_notes text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_app public.land_applications := app.lock_visit_application(p_id);
  v_key text;
begin
  if p_checklist is null or jsonb_typeof(p_checklist) <> 'object' or exists (
    select 1 from jsonb_each(p_checklist) e left join public.checklist_items i on i.key = e.key
    where i.key is null or length(e.value #>> '{}') > 1000
       or (e.value <> 'null'::jsonb and jsonb_typeof(e.value) <>
           case i.type when 'yes_no' then 'boolean' when 'number' then 'number' else 'string' end)) then
    perform app.fail('checklist_invalid');
  end if;
  select key into v_key from public.checklist_items
  where active and required and trim(coalesce(p_checklist ->> key, '')) = '' order by sort limit 1;
  if v_key is not null then perform app.fail('checklist_incomplete', v_key); end if;
  if p_latitude is null or p_longitude is null then perform app.fail('gps_required'); end if;
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then perform app.fail('invalid_gps'); end if;
  if p_score is null or p_score not between 0 and 100 then perform app.fail('invalid_score'); end if;
  if p_suitable is null then perform app.fail('result_required'); end if;
  if length(coalesce(p_notes, '')) > 2000 then perform app.fail('too_long'); end if;
  if not exists (select 1 from public.files where kind = 'site_photo' and ref_id = p_id and created_at >= v_app.visit_stage_since) then
    perform app.fail('photo_required');
  end if;
  insert into public.site_visits (application_id, scheduled_at) values (p_id, now())
  on conflict (application_id) where completed_at is null do nothing;
  update public.site_visits set completed_at = now(), visitor = auth.uid(), checklist = p_checklist,
    latitude = p_latitude, longitude = p_longitude, score = p_score, suitable = p_suitable, notes = trim(coalesce(p_notes, ''))
  where application_id = p_id and completed_at is null;
  perform app.add_event(p_id, 'visit_completed', null, null, '');
  perform app.notify_admins('visit_completed', v_app.ref_no || ': পরিদর্শন শেষ, সিদ্ধান্ত দরকার',
    v_app.ref_no || ': visit done, decision needed', '/applications/' || p_id);
end $$;

-- Projects --------------------------------------------------------------------------------------

-- Everything a project needs before people outside the company can see it.
create function app.check_publishable(p_project uuid) returns void
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.projects;
begin
  select * into v from public.projects where id = p_project;
  if trim(v.location) = '' or trim(v.description) = '' or v.latitude is null or v.longitude is null then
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

create function public.save_project(p_id uuid, p_name text, p_location text, p_description text,
  p_latitude numeric, p_longitude numeric) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v_id uuid := p_id;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then perform app.fail('name_required'); end if;
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then perform app.fail('invalid_gps'); end if;
  if v_id is null then
    insert into public.projects (name, location, description, latitude, longitude, created_by)
    values (trim(p_name), trim(coalesce(p_location, '')), trim(coalesce(p_description, '')), p_latitude, p_longitude, v_me)
    returning id into v_id;
  else
    update public.projects set name = trim(p_name), location = trim(coalesce(p_location, '')),
      description = trim(coalesce(p_description, '')), latitude = p_latitude, longitude = p_longitude
    where id = v_id;
    if not found then perform app.fail('not_found'); end if;
    -- A published project must stay complete.
    if (select published from public.projects where id = v_id) then perform app.check_publishable(v_id); end if;
  end if;
  return v_id;
end $$;

-- Links an approved application to an existing project, or to a new one if p_project is NULL.
create function public.link_application_project(p_id uuid, p_project uuid, p_name text default null) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_app public.land_applications; v_project uuid := p_project;
begin
  perform app.require_admin();
  select * into v_app from public.land_applications where id = p_id for update;
  if v_app.id is null then perform app.fail('not_found'); end if;
  if (select kind from public.workflow_stages where code = v_app.stage) <> 'approved' then perform app.fail('not_approved'); end if;
  if v_app.project_id is not null then perform app.fail('already_linked'); end if;
  if v_project is null then
    v_project := public.save_project(null, p_name, '', '', null, null);
  elsif not exists (select 1 from public.projects where id = v_project) then
    perform app.fail('not_found');
  end if;
  update public.land_applications set project_id = v_project where id = p_id;
  perform app.add_event(p_id, 'project_linked', null, null, (select code from public.projects where id = v_project));
  perform app.notify(v_app.owner_id, 'project_linked', v_app.ref_no || ': প্রকল্পে যুক্ত হয়েছে',
    v_app.ref_no || ': linked to a project', '/applications/' || p_id);
  return v_project;
end $$;

create function public.set_project_published(p_id uuid, p_published boolean) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  perform 1 from public.projects where id = p_id for update;
  if not found then perform app.fail('not_found'); end if;
  if p_published then perform app.check_publishable(p_id); end if;
  update public.projects set published = p_published,
    published_at = case when p_published then coalesce(published_at, now()) else published_at end
  where id = p_id;
end $$;
