-- File functions, storage rules, row-level security, grants and audit triggers.
-- Keep the grant section last: it removes Supabase's default access, then adds back only what is needed.

-- File functions -------------------------------------------------------------------------

-- Whether the current user may add a file of this kind to this record, right now.
create function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case p_kind
    when 'application_doc' then exists (
      select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
      where a.id = p_ref and s.owner_can_edit and app.acts_as_owner(a.owner_id))
    when 'site_photo' then exists (
      select 1 from public.land_applications a join public.workflow_stages s on s.code = a.stage
      where a.id = p_ref and s.kind = 'visit' and app.can_work_on(a.id))
    -- An owner may replace their NID. Staff may only add it before the owner claims the account.
    when 'nid' then app.has_consent(p_ref) and ((p_ref = auth.uid() and app.role() is not null) or (
      app.can_manage_person(p_ref) and exists (select 1 from public.profiles where id = p_ref and activated_at is null)))
    when 'receipt' then exists (
      select 1 from public.payments p where p.id = p_ref and p.method = 'cash'
        and p.status in ('awaiting_approval','pending_verification')
        and ((p.payer_id = auth.uid() and app.role() is not null) or app.can_verify_cash()))
    when 'project_photo' then app.is_admin() and exists (select 1 from public.projects where id = p_ref)
    else false end
$$;

create function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.role() is not null and case p_kind
    when 'application_doc' then app.can_see_application(p_ref)
    when 'site_photo' then app.can_work_on(p_ref)
    when 'nid' then p_ref = auth.uid() or app.can_manage_person(p_ref)
    when 'receipt' then exists (select 1 from public.payments p where p.id = p_ref and (p.payer_id = auth.uid() or app.can_verify_cash()))
    when 'project_photo' then app.can_see_project(p_ref)
    else false end
$$;

-- Paths look like application_doc/<record id>/<random id>.jpg. Anything else is refused.
create function app.can_upload_path(p_path text) returns boolean
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if p_path !~ '^[a-z_]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$' then
    return false;
  end if;
  return coalesce(app.can_add_file(split_part(p_path, '/', 1), split_part(p_path, '/', 2)::uuid), false);
end $$;

create function app.can_download_path(p_path text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.role() is not null and exists (
    select 1 from public.file_access_log where path = p_path and viewer = auth.uid() and expires_at > now())
$$;

-- Adds an uploaded file to its record. Size and type come from storage, not from the browser.
create function public.register_file(p_path text, p_doc_type text, p_name text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v_kind text := split_part(p_path, '/', 1);
  v_ref uuid;
  v_meta jsonb;
  v_version integer := 1;
  v_id uuid;
begin
  if not app.can_upload_path(p_path) then perform app.fail('access_denied'); end if;
  v_ref := split_part(p_path, '/', 2)::uuid;
  select metadata into v_meta from storage.objects
  where bucket_id = 'documents' and name = p_path and owner_id = v_me::text;
  if not found then perform app.fail('file_missing'); end if;
  if v_kind in ('site_photo','project_photo') and v_meta ->> 'mimetype' not like 'image/%' then perform app.fail('image_required'); end if;
  if v_kind = 'application_doc' then
    if not exists (select 1 from public.document_types where key = p_doc_type and active) then perform app.fail('invalid_value'); end if;
    -- Locking the application keeps version numbers in order. It also stops a file being added
    -- just after the application was submitted, so check the rule again once it is locked.
    perform 1 from public.land_applications where id = v_ref for update;
    if not app.can_upload_path(p_path) then perform app.fail('access_denied'); end if;
    select coalesce(max(version), 0) + 1 into v_version from public.files
    where kind = 'application_doc' and ref_id = v_ref and doc_type = p_doc_type;
  end if;
  insert into public.files (path, kind, ref_id, doc_type, version, name, mime, size, uploaded_by)
  values (p_path, v_kind, v_ref, case when v_kind = 'application_doc' then p_doc_type end, v_version,
          left(coalesce(nullif(trim(p_name), ''), 'file'), 200), v_meta ->> 'mimetype', (v_meta ->> 'size')::integer, v_me)
  returning id into v_id;
  -- A new NID image has to be checked again.
  if v_kind = 'nid' then
    update public.profiles set nid_verified_at = null, nid_verified_by = null where id = v_ref and nid_verified_at is not null;
  end if;
  return v_id;
end $$;

-- Logs the access and allows the download for two minutes. Returns the storage path.
create function public.open_file(p_file uuid) returns text
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v public.files;
begin
  select * into v from public.files where id = p_file;
  if v.id is null or not app.can_read_file(v.kind, v.ref_id) then perform app.fail('not_found'); end if;
  insert into public.file_access_log (viewer, file_id, path, expires_at) values (v_me, v.id, v.path, now() + interval '2 minutes');
  if v.kind = 'nid' then
    insert into public.pii_access_log (viewer, subject, what, reason) values (v_me, v.ref_id, 'NID image', 'opened file');
  end if;
  return v.path;
end $$;

-- Staff confirm the NID of landowners they created. Admins can confirm anyone's. Nobody confirms their own.
create function public.verify_nid(p_user uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user();
begin
  if p_user = v_me or not app.can_manage_person(p_user) then perform app.fail('access_denied'); end if;
  perform 1 from public.profiles where id = p_user for update;
  if not exists (select 1 from app.personal_data where user_id = p_user and nid_hash is not null)
     or not exists (select 1 from public.files where kind = 'nid' and ref_id = p_user) then
    perform app.fail('nid_missing');
  end if;
  update public.profiles set nid_verified_at = now(), nid_verified_by = v_me where id = p_user;
  perform app.notify(p_user, 'nid_verified', 'আপনার NID যাচাই হয়েছে', 'Your NID has been verified', '/profile');
end $$;

-- Private file storage ----------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- There are no update or delete rules, so a stored file can never be replaced or removed by a user.
create policy "documents upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and app.can_upload_path(name));
create policy "documents download" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and app.can_download_path(name));

-- Row-level security ------------------------------------------------------------------------

do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('public','app') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;

-- Config: signed-in users can read it, because forms are built from it. Only admins can change it.
do $$
declare t text;
begin
  foreach t in array array['workflow_stages','workflow_transitions','form_fields','document_types',
                           'checklist_items','payment_items','rates','crew_templates','role_defaults','app_settings'] loop
    if t = 'app_settings' then
      execute format('create policy read on public.%I for select to authenticated using (app.is_admin())', t);
    else
      execute format('create policy read on public.%I for select to authenticated using (app.role() is not null)', t);
    end if;
    execute format('create policy admin_insert on public.%I for insert to authenticated with check (app.is_admin())', t);
    execute format('create policy admin_update on public.%I for update to authenticated using (app.is_admin()) with check (app.is_admin())', t);
  end loop;
end $$;

-- Published legal text can be read before signing up.
create policy read_published on public.legal_documents for select to anon, authenticated using (published);
create policy admin_read on public.legal_documents for select to authenticated using (app.is_admin());
create policy admin_insert on public.legal_documents for insert to authenticated with check (app.is_admin());
create policy admin_update on public.legal_documents for update to authenticated using (app.is_admin()) with check (app.is_admin());

create policy read on public.profiles for select to authenticated using (
  (id = auth.uid() and app.role() is not null)
  or app.can_manage_person(id)
  or exists (select 1 from public.land_applications a where a.owner_id = profiles.id and app.can_work_on(a.id)));
create policy read on public.consents for select to authenticated using (app.role() is not null and (user_id = auth.uid() or app.is_admin()));
create policy read on public.audit_log for select to authenticated using (app.is_admin());
create policy read on public.pii_access_log for select to authenticated using (app.is_admin());
create policy read on public.file_access_log for select to authenticated using (app.is_admin());
create policy read on public.gateway_events for select to authenticated using (app.is_admin());
create policy read on public.notifications for select to authenticated using (user_id = auth.uid() and app.role() is not null);

create policy read on public.land_applications for select to authenticated using (app.can_see_application(id));
create policy read on public.application_events for select to authenticated using (app.can_see_application(application_id));
-- Visit notes and scores are for the company only. The owner sees the date and the decision.
create policy read on public.site_visits for select to authenticated using (app.can_work_on(application_id));
create policy read on public.files for select to authenticated using (app.can_read_file(kind, ref_id));

create policy read on public.projects for select to authenticated using (app.can_see_project(id));
create policy read on public.project_members for select to authenticated using (
  app.role() is not null and (user_id = auth.uid() or app.is_admin()));

create policy read on public.payment_dues for select to authenticated using (
  app.role() is not null and (user_id = auth.uid() or app.is_admin()
    or (application_id is not null and app.can_work_on(application_id))));
create policy read on public.payments for select to authenticated using (
  app.role() is not null and (payer_id = auth.uid() or app.is_admin()
    or (method = 'cash' and status = 'pending_verification' and app.can_verify_cash())));

-- The names of payers, for people who verify cash. Other profile details stay private.
create function public.cash_queue()
returns table (id uuid, ref_no text, payer_name text, label_bn text, label_en text, amount numeric, paid_on date, note text, created_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select p.id, p.ref_no, pr.full_name, d.label_bn, d.label_en, p.amount, p.paid_on, p.note, p.created_at
  from public.payments p join public.profiles pr on pr.id = p.payer_id join public.payment_dues d on d.id = p.due_id
  where p.method = 'cash' and p.status = 'pending_verification' and p.payer_id <> auth.uid() and app.can_verify_cash()
  order by p.created_at
$$;

-- updated_at and audit triggers -----------------------------------------------------------------

do $$
declare t record;
begin
  for t in select c.table_schema, c.table_name from information_schema.columns c
           join pg_tables p on p.schemaname = c.table_schema and p.tablename = c.table_name
           where c.table_schema = 'public' and c.column_name = 'updated_at' loop
    execute format('create trigger touch before update on %I.%I for each row execute function app.touch()', t.table_schema, t.table_name);
  end loop;
  for t in select schemaname, tablename from pg_tables where schemaname in ('public','app') and tablename <> 'audit_log' loop
    execute format('create trigger audit after insert or update or delete on %I.%I for each row execute function app.audit()', t.schemaname, t.tablename);
  end loop;
end $$;

-- Grants ------------------------------------------------------------------------------------------

revoke all on all tables in schema public, app from public, anon, authenticated;
revoke all on all sequences in schema public, app from public, anon, authenticated;
revoke all on all functions in schema public, app from public, anon, authenticated, service_role;
-- New tables and functions start with no client access, so a later migration must grant it on purpose.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges revoke execute on functions from public;

grant select on all tables in schema public to authenticated;
grant select on public.legal_documents to anon;
grant insert, update on public.workflow_stages, public.workflow_transitions, public.form_fields, public.document_types,
  public.checklist_items, public.payment_items, public.rates, public.crew_templates, public.legal_documents to authenticated;
grant update on public.role_defaults, public.app_settings to authenticated;

-- Helper functions used inside the row-level security rules.
grant execute on function
  app.role(), app.is_admin(), app.can_manage_person(uuid), app.can_work_on(uuid), app.can_see_application(uuid),
  app.can_see_project(uuid), app.can_read_file(text, uuid), app.can_verify_cash(),
  app.can_upload_path(text), app.can_download_path(text),
  app.fail(text, text)   -- it only raises an error; triggers on the config tables need it
to authenticated;

grant execute on function
  public.my_profile(), public.accept_legal(), public.save_personal_data(uuid, text, text, text, text),
  public.read_personal_data(uuid, text), public.request_phone_code(uuid), public.verify_phone_code(uuid, text, boolean),
  public.verify_nid(uuid), public.mark_notifications_read(),
  public.admin_update_user(uuid, text, boolean, boolean, boolean, numeric, boolean, boolean, text[], text[]),
  public.save_application(uuid, uuid, jsonb), public.available_actions(uuid),
  public.transition_application(uuid, text, text), public.assign_application(uuid, uuid),
  public.review_document(uuid, text, text), public.schedule_visit(uuid, timestamptz),
  public.complete_visit(uuid, jsonb, numeric, numeric, integer, boolean, text),
  public.save_project(uuid, text, text, text, numeric, numeric),
  public.link_application_project(uuid, uuid, text), public.set_project_published(uuid, boolean),
  public.create_payment(uuid, text, numeric, date, text, uuid), public.approve_payment(uuid),
  public.verify_cash_payment(uuid, text), public.reject_payment(uuid, text),
  public.refund_payment(uuid, numeric, text, uuid), public.waive_due(uuid, text),
  public.gateway_reviews(), public.resolve_gateway_review(text, text),
  public.list_dues(), public.cash_queue(), public.admin_summary(),
  public.register_file(text, text, text), public.open_file(uuid)
to authenticated;

-- Server functions only. A signed-in user can never call these.
grant execute on function
  public.check_can_create_landowner(uuid, text), public.register_staff_created(uuid, uuid, text, text),
  public.discard_new_profile(uuid),
  public.request_activation(text), public.complete_activation(text, text), public.undo_activation(uuid),
  public.begin_gateway_session(uuid, uuid), public.save_gateway_url(text, text),
  public.record_gateway_result(text, boolean, text, numeric, text, text),
  public.flag_gateway_review(text, text, text),
  public.claim_messages(integer), public.finish_message(uuid, boolean)
to service_role;

-- The login trigger runs as the Supabase login service.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema app to supabase_auth_admin;
    grant execute on function app.handle_new_user() to supabase_auth_admin;
  end if;
end $$;
