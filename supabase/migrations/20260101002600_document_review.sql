-- Document review with the landowner (the owner's request, 2026-12-07).
-- - Approving a document, or marking a problem with it, tells the landowner at once, also by SMS.
-- - During the review, the landowner can send a new file for a document that has a problem. Only for that document,
--   and the company is told.
-- - The company and the landowner can write to each other about the application. A message to the landowner
--   also goes by SMS.
-- Rejecting the whole application was already possible with the "Reject" action at the top of the page.

-- SMS for the new events. Messages to the company stay in the app.
update public.app_settings
set value = value || '{"document_accepted":["sms"],"document_problem":["sms"],"application_message":["sms"]}'::jsonb
where key = 'external_channels';

-- Review --------------------------------------------------------------------------------------------------------

create or replace function public.review_document(p_file uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user(); v_file public.files; v_kind text; v_note text := trim(coalesce(p_note, ''));
  v_app public.land_applications; v_doc public.document_types;
begin
  select * into v_file from public.files where id = p_file and kind = 'application_doc' for update;
  if v_file.id is null or not app.can_work_on(v_file.ref_id) then perform app.fail('access_denied'); end if;
  -- Locking the application stops it moving to another stage during the review.
  select a.* into v_app from public.land_applications a where a.id = v_file.ref_id for update;
  select s.kind into v_kind from public.workflow_stages s where s.code = v_app.stage;
  if v_kind <> 'review' then perform app.fail('not_in_review'); end if;
  if p_status not in ('accepted','problem') then perform app.fail('invalid_value'); end if;
  if p_status = 'problem' and length(v_note) < 3 then perform app.fail('reason_required'); end if;
  if not exists (select 1 from app.latest_documents(v_file.ref_id) where id = p_file) then perform app.fail('old_version'); end if;
  if v_file.review_status = p_status and v_file.review_note = v_note then return; end if;
  update public.files set review_status = p_status, review_note = v_note, reviewed_by = v_me where id = p_file;
  select * into v_doc from public.document_types where key = v_file.doc_type;
  if p_status = 'accepted' then
    perform app.add_event(v_app.id, 'document_accepted', null, null, '', jsonb_build_object('doc_type', v_doc.key));
    perform app.notify(v_app.owner_id, 'document_accepted',
      v_app.ref_no || ': "' || v_doc.label_bn || '" অনুমোদিত হয়েছে।',
      v_app.ref_no || ': "' || v_doc.label_en || '" was approved.',
      '/applications/' || v_app.id);
  else
    perform app.add_event(v_app.id, 'document_problem', null, null, v_note, jsonb_build_object('doc_type', v_doc.key));
    perform app.notify(v_app.owner_id, 'document_problem',
      v_app.ref_no || ': "' || v_doc.label_bn || '" কাগজে সমস্যা: ' || v_note || ' নতুন ফাইল দিন।',
      v_app.ref_no || ': problem with "' || v_doc.label_en || '": ' || v_note || ' Please send a new file.',
      '/applications/' || v_app.id);
  end if;
end $$;

-- Sending a new file during the review ---------------------------------------------------------------------------

-- Whether the owner may send a new file for this document now: during the review, only for a document with a problem.
create function app.can_resend_document(p_app uuid, p_doc_type text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (
    select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
    where a.id = p_app and s.kind = 'review' and app.acts_as_owner(a.owner_id))
  and exists (
    select 1 from app.latest_documents(p_app) d
    where (p_doc_type is null or d.doc_type = p_doc_type) and d.review_status = 'problem')
$$;

alter function app.can_add_file(text, uuid) rename to can_add_file_2500;
create function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.can_add_file_2500(p_kind, p_ref) or (p_kind = 'application_doc' and app.can_resend_document(p_ref, null))
$$;

alter function public.register_file(text, text, text) rename to register_file_2500;
alter function public.register_file_2500(text, text, text) set schema app;
create function public.register_file(p_path text, p_doc_type text, p_name text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_kind text := split_part(p_path, '/', 1);
  v_ref uuid;
  v_review boolean := false;
  v_id uuid;
  v_app public.land_applications;
  v_doc public.document_types;
begin
  if v_kind = 'application_doc' and p_path ~ '^application_doc/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/' then
    v_ref := split_part(p_path, '/', 2)::uuid;
    v_review := not coalesce(app.can_add_file_2500(v_kind, v_ref), false);
    -- During the review, only a document with a problem can get a new file.
    if v_review and not app.can_resend_document(v_ref, p_doc_type) then perform app.fail('access_denied'); end if;
  end if;
  v_id := app.register_file_2500(p_path, p_doc_type, p_name);
  if v_review then
    select * into v_app from public.land_applications where id = v_ref;
    select * into v_doc from public.document_types where key = p_doc_type;
    perform app.add_event(v_ref, 'document_resent', null, null, '', jsonb_build_object('doc_type', v_doc.key));
    perform app.notify_admins('document_resent',
      v_app.ref_no || ': "' || v_doc.label_bn || '" এর নতুন ফাইল এসেছে।',
      v_app.ref_no || ': a new file for "' || v_doc.label_en || '" has arrived.',
      '/applications/' || v_ref);
  end if;
  return v_id;
end $$;

-- Messages -------------------------------------------------------------------------------------------------------

create table public.application_messages (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.land_applications (id),
  sender_id uuid not null references public.profiles (id),
  sender_name text not null default '',
  from_company boolean not null,
  -- The document the message is about, if any.
  doc_type text references public.document_types (key),
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index on public.application_messages (application_id, created_at);

create function public.send_application_message(p_app uuid, p_body text, p_doc_type text default null) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v_app public.land_applications;
  v_company boolean;
  v_body text := trim(coalesce(p_body, ''));
  v_id uuid;
begin
  select * into v_app from public.land_applications where id = p_app;
  if v_app.id is null or not app.can_see_application(p_app) then perform app.fail('access_denied'); end if;
  if length(v_body) < 1 or length(v_body) > 2000 then perform app.fail('invalid_value'); end if;
  if p_doc_type is not null and not exists (select 1 from public.document_types where key = p_doc_type) then perform app.fail('invalid_value'); end if;
  v_company := app.can_work_on(p_app) and not app.acts_as_owner(v_app.owner_id);
  if not v_company and not app.acts_as_owner(v_app.owner_id) then perform app.fail('access_denied'); end if;
  insert into public.application_messages (application_id, sender_id, sender_name, from_company, doc_type, body)
  values (p_app, v_me, coalesce((select full_name from public.profiles where id = v_me), ''), v_company, p_doc_type, v_body)
  returning id into v_id;
  if v_company then
    perform app.notify(v_app.owner_id, 'application_message',
      v_app.ref_no || ': নতুন বার্তা: ' || left(v_body, 120),
      v_app.ref_no || ': new message: ' || left(v_body, 120),
      '/applications/' || p_app);
  else
    perform app.notify_admins('application_message_in',
      v_app.ref_no || ': আবেদনকারীর বার্তা: ' || left(v_body, 120),
      v_app.ref_no || ': message from the applicant: ' || left(v_body, 120),
      '/applications/' || p_app);
  end if;
  return v_id;
end $$;

-- Access ---------------------------------------------------------------------------------------------------------

alter table public.application_messages enable row level security;
revoke all on public.application_messages from public, anon, authenticated;
grant select on public.application_messages to authenticated;
create policy read on public.application_messages for select to authenticated using (app.can_see_application(application_id));
create trigger audit after insert or update or delete on public.application_messages for each row execute function app.audit();

revoke all on function
  app.can_resend_document(uuid, text), app.can_add_file_2500(text, uuid), app.can_add_file(text, uuid),
  app.register_file_2500(text, text, text), public.register_file(text, text, text),
  public.send_application_message(uuid, text, text)
from public, anon, authenticated, service_role;
grant execute on function public.register_file(text, text, text), public.send_application_message(uuid, text, text) to authenticated;
