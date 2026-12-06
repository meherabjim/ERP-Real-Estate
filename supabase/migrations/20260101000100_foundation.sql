-- Phase 0: roles, permissions, encrypted personal data, consent, audit log, notifications.
--
-- Security model
--   * `app` is a private schema. It is not exposed by the API.
--   * Clients may only SELECT (filtered by row-level security) and call RPC functions.
--     Config tables are the one exception: a Super Admin may insert and update them.
--   * Every table gets an audit trigger. Table and function grants are set in the last migration.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, anon, service_role;

-- Roles and permissions ------------------------------------------------------------

create table public.role_defaults (
  role text primary key check (role in ('super_admin','staff','landowner','investor','contractor','tenant')),
  label_bn text not null,
  label_en text not null,
  can_pay_online boolean not null default false,
  can_pay_cash boolean not null default false,
  -- Payments above this amount need admin approval. NULL means there is no limit.
  approval_threshold numeric(14,2) check (approval_threshold >= 0),
  can_verify_cash boolean not null default false,
  modules text[] not null default '{}'
    check (modules <@ array['land','investment','construction','property','reports']),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null default '' check (length(full_name) <= 120),
  role text not null default 'landowner' references public.role_defaults (role),
  active boolean not null default true,
  -- Per-user overrides. NULL means "use the role default".
  can_pay_online boolean,
  can_pay_cash boolean,
  approval_threshold numeric(14,2) check (approval_threshold >= 0),
  -- TRUE means this user has no limit, whatever the role default is.
  no_approval_limit boolean not null default false,
  can_verify_cash boolean,
  modules text[] check (modules <@ array['land','investment','construction','property','reports']),
  -- Work queues given to a staff member.
  queues text[] not null default '{}'
    check (queues <@ array['new_applications','document_review','site_visit','payment_verification']),
  created_by uuid references public.profiles (id),
  activated_at timestamptz,          -- set when a staff-created account is claimed by its owner
  phone_verified_at timestamptz,
  nid_verified_at timestamptz,
  nid_verified_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The current user's role, or NULL when logged out or deactivated. NULL blocks everything.
create function app.role() returns text
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create function app.is_admin() returns boolean
language sql stable set search_path = pg_catalog, app, pg_temp as $$
  select coalesce(app.role() = 'super_admin', false)
$$;

-- What a user may actually do: their overrides on top of their role defaults.
create function app.permissions(p_user uuid)
returns table (role text, can_pay_online boolean, can_pay_cash boolean,
               approval_threshold numeric, can_verify_cash boolean, modules text[])
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select p.role,
         coalesce(p.can_pay_online, d.can_pay_online),
         coalesce(p.can_pay_cash, d.can_pay_cash),
         case when p.no_approval_limit then null else coalesce(p.approval_threshold, d.approval_threshold) end,
         p.role = 'super_admin' or coalesce(p.can_verify_cash, d.can_verify_cash),
         case when p.role = 'super_admin'
              then array['land','investment','construction','property','reports']
              else coalesce(p.modules, d.modules) end
  from public.profiles p join public.role_defaults d on d.role = p.role
  where p.id = p_user and p.active
$$;

create function app.has_module(p_module text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce((select p_module = any (modules) from app.permissions(auth.uid())), false)
$$;

create function app.has_queue(p_queue text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce((select p_queue = any (queues) from public.profiles
                   where id = auth.uid() and active and role = 'staff'), false)
$$;

-- Raises an error the UI can translate. `p_code` is looked up in src/lib/errors.ts.
create function app.fail(p_code text, p_detail text default null) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  raise exception '%', p_code using errcode = 'P0001', detail = coalesce(p_detail, '');
end $$;

create function app.require_user() returns uuid
language plpgsql stable set search_path = pg_catalog, app, pg_temp as $$
begin
  if app.role() is null then perform app.fail('not_signed_in'); end if;
  return auth.uid();
end $$;

create function app.require_admin() returns uuid
language plpgsql stable set search_path = pg_catalog, app, pg_temp as $$
begin
  if not app.is_admin() then perform app.fail('access_denied'); end if;
  return auth.uid();
end $$;

-- Audit log --------------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,               -- NULL for a server function or the database owner
  actor_name text not null,
  table_name text not null,
  row_id text,
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_value jsonb,          -- for an update, only the fields that changed
  new_value jsonb
);
create index on public.audit_log (table_name, row_id);
create index on public.audit_log (at desc);

-- Hides values that must never be copied into the log in readable form.
create function app.redact(p jsonb) returns jsonb
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_object_agg(key,
    case when value <> 'null'::jsonb and (key like '%\_enc' or key like '%\_hash')
         then '"[hidden]"'::jsonb else value end), '{}'::jsonb)
  from jsonb_each(p)
$$;

create function app.audit() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_diff_old jsonb;
  v_diff_new jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, v_old -> n.key), jsonb_object_agg(n.key, n.value)
      into v_diff_old, v_diff_new
      from jsonb_each(v_new) n
     where n.value is distinct from v_old -> n.key and n.key <> 'updated_at';
    if v_diff_new is null then return null; end if;
    v_old := v_diff_old;
    v_new := v_diff_new;
  end if;
  insert into public.audit_log (actor, actor_name, table_name, row_id, action, old_value, new_value)
  values (auth.uid(),
          coalesce((select full_name from public.profiles where id = auth.uid()), 'system'),
          tg_table_name,
          coalesce(v_row ->> 'id', v_row ->> 'user_id', v_row ->> 'key', v_row ->> 'code', v_row ->> 'role'),
          tg_op, app.redact(v_old), app.redact(v_new));
  return null;
end $$;

-- Used on every table whose rows must never change once written.
create function app.block_change() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  perform app.fail('append_only', tg_table_name);
  return null;
end $$;

create trigger audit_log_append_only before update or delete or truncate on public.audit_log
  for each statement execute function app.block_change();

create function app.touch() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Settings, legal text and consent -------------------------------------------------------

create table public.app_settings (
  key text primary key,
  label_bn text not null,
  label_en text not null,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create function app.setting(p_key text) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select value from public.app_settings where key = p_key
$$;

create table public.legal_documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('terms','privacy','consent')),
  version integer not null check (version > 0),
  title_bn text not null,
  title_en text not null,
  body_bn text not null,
  body_en text not null,
  -- TRUE until a lawyer has reviewed the text. The UI shows a warning while it is TRUE.
  is_placeholder boolean not null default true,
  published boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (kind, version)
);

-- A published text is what people agreed to, so it cannot change. Publish a new version instead.
create function app.protect_legal() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if old.published and (new.published, new.kind, new.version, new.title_bn, new.title_en, new.body_bn, new.body_en)
      is distinct from (old.published, old.kind, old.version, old.title_bn, old.title_en, old.body_bn, old.body_en) then
    perform app.fail('legal_published');
  end if;
  return new;
end $$;
create trigger protect_legal before update on public.legal_documents
  for each row execute function app.protect_legal();

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  legal_document_id uuid not null references public.legal_documents (id),
  -- 'self': accepted in the app. 'assisted': confirmed by phone code while staff helped.
  method text not null check (method in ('self','assisted')),
  recorded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (user_id, legal_document_id, method)
);
create trigger consents_append_only before update or delete on public.consents
  for each statement execute function app.block_change();

-- The latest published version of each legal text.
create function app.current_legal() returns setof public.legal_documents
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select distinct on (kind) * from public.legal_documents where published order by kind, version desc
$$;

create function app.has_consent(p_user uuid, p_self_only boolean default false) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select exists (select 1 from app.current_legal()) and not exists (
    select 1 from app.current_legal() l
    where not exists (select 1 from public.consents c
                      where c.user_id = p_user and c.legal_document_id = l.id
                        and (c.method = 'self' or not p_self_only)))
$$;

create function public.accept_legal() returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_user uuid := app.require_user();
begin
  insert into public.consents (user_id, legal_document_id, method, recorded_by)
  select v_user, l.id, 'self', v_user from app.current_legal() l
  on conflict do nothing;
end $$;

-- Encrypted personal data ----------------------------------------------------------------

-- The key is kept in Supabase Vault under the name 'pii_key'. Losing it makes this data unreadable.
create function app.pii_key() returns text
language plpgsql stable security definer set search_path = pg_catalog, app, pg_temp as $$
declare v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name = 'pii_key';
  if v is null or length(v) < 32 then perform app.fail('pii_key_missing'); end if;
  return v;
end $$;

create function app.encrypt(p text) returns bytea
language sql volatile security definer set search_path = pg_catalog, app, extensions, pg_temp as $$
  select case when coalesce(p, '') = '' then null else pgp_sym_encrypt(p, app.pii_key()) end
$$;
create function app.decrypt(p bytea) returns text
language sql stable security definer set search_path = pg_catalog, app, extensions, pg_temp as $$
  select case when p is null then null else pgp_sym_decrypt(p, app.pii_key()) end
$$;
-- A keyed hash, so phone numbers and codes can be matched without storing them in plain text.
create function app.keyed_hash(p text) returns text
language sql stable security definer set search_path = pg_catalog, app, extensions, pg_temp as $$
  select encode(hmac(p, app.pii_key(), 'sha256'), 'hex')
$$;

-- Accepts 01712345678, 8801712345678 or +880 1712-345678. Returns 8801712345678, or fails.
create function app.normalize_phone(p text) returns text
language plpgsql immutable set search_path = pg_catalog, app, pg_temp as $$
declare v text := regexp_replace(translate(coalesce(p, ''), '০১২৩৪৫৬৭৮৯', '0123456789'), '[\s+()-]', '', 'g');
begin
  if v ~ '^01[0-9]{9}$' then v := '88' || v; end if;
  if v !~ '^8801[0-9]{9}$' then perform app.fail('invalid_phone'); end if;
  return v;
end $$;

create table app.personal_data (
  user_id uuid primary key references public.profiles (id),
  phone_enc bytea,
  phone_hash text unique,       -- one account per phone number
  nid_enc bytea,
  nid_hash text unique,         -- one account per NID
  bank_enc bytea,
  updated_at timestamptz not null default now()
);

create table public.pii_access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  viewer uuid,
  subject uuid not null references public.profiles (id),
  what text not null,
  reason text not null
);
create trigger pii_log_append_only before update or delete or truncate on public.pii_access_log
  for each statement execute function app.block_change();

-- Staff may open the personal data of landowners they created. Admins may open anyone's.
create function app.can_manage_person(p_user uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or (app.role() = 'staff' and app.has_module('land') and exists (
    select 1 from public.profiles where id = p_user and role = 'landowner' and created_by = auth.uid()))
$$;

create function app.store_phone(p_user uuid, p_phone text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_phone text := app.normalize_phone(p_phone);
  v_hash text := app.keyed_hash(v_phone);
begin
  if exists (select 1 from app.personal_data where phone_hash = v_hash and user_id <> p_user) then
    perform app.fail('phone_in_use');
  end if;
  -- A new number has not been verified, so the old verification no longer counts.
  if not exists (select 1 from app.personal_data where user_id = p_user and phone_hash = v_hash) then
    update public.profiles set phone_verified_at = null where id = p_user;
  end if;
  insert into app.personal_data (user_id, phone_enc, phone_hash)
  values (p_user, app.encrypt(v_phone), v_hash)
  on conflict (user_id) do update
    set phone_enc = excluded.phone_enc, phone_hash = excluded.phone_hash, updated_at = now()
    where app.personal_data.phone_hash is distinct from excluded.phone_hash;
end $$;

-- An empty value leaves the stored one unchanged.
create function public.save_personal_data(p_user uuid, p_full_name text, p_phone text, p_nid text, p_bank text)
returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_user();
  v_nid text := regexp_replace(translate(coalesce(p_nid, ''), '০১২৩৪৫৬৭৮৯', '0123456789'), '[\s-]', '', 'g');
  v_old_nid text;
begin
  if p_user <> v_me and not app.can_manage_person(p_user) then perform app.fail('access_denied'); end if;
  -- Once the owner has claimed the account, staff can no longer change these details.
  if p_user <> v_me and not app.is_admin()
     and exists (select 1 from public.profiles where id = p_user and activated_at is not null) then
    perform app.fail('access_denied');
  end if;
  if p_user = v_me and not app.has_consent(v_me) then perform app.fail('consent_required'); end if;
  if coalesce(trim(p_full_name), '') <> '' then
    update public.profiles set full_name = trim(p_full_name) where id = p_user;
  end if;
  insert into app.personal_data (user_id) values (p_user) on conflict do nothing;
  if coalesce(trim(p_phone), '') <> '' then perform app.store_phone(p_user, p_phone); end if;
  if v_nid <> '' then
    if v_nid !~ '^([0-9]{10}|[0-9]{13}|[0-9]{17})$' then perform app.fail('invalid_nid'); end if;
    select nid_hash into v_old_nid from app.personal_data where user_id = p_user;
    if v_old_nid is distinct from app.keyed_hash(v_nid) then
      if exists (select 1 from app.personal_data where nid_hash = app.keyed_hash(v_nid)) then
        perform app.fail('nid_in_use');
      end if;
      update app.personal_data
         set nid_enc = app.encrypt(v_nid), nid_hash = app.keyed_hash(v_nid), updated_at = now()
       where user_id = p_user;
      update public.profiles set nid_verified_at = null, nid_verified_by = null where id = p_user;
    end if;
  end if;
  if coalesce(trim(p_bank), '') <> '' then
    if length(p_bank) > 500 then perform app.fail('too_long'); end if;
    update app.personal_data set bank_enc = app.encrypt(trim(p_bank)), updated_at = now() where user_id = p_user;
  end if;
end $$;

-- The only way to read personal data. Every call is logged, including your own.
create function public.read_personal_data(p_user uuid, p_reason text)
returns table (phone text, nid text, bank text)
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user();
begin
  if p_user <> v_me and not app.can_manage_person(p_user) then perform app.fail('access_denied'); end if;
  if p_user <> v_me and length(trim(coalesce(p_reason, ''))) < 3 then perform app.fail('reason_required'); end if;
  insert into public.pii_access_log (viewer, subject, what, reason)
  values (v_me, p_user, 'phone, nid, bank', coalesce(nullif(trim(p_reason), ''), 'own profile'));
  return query select app.decrypt(d.phone_enc), app.decrypt(d.nid_enc), app.decrypt(d.bank_enc)
               from app.personal_data d where d.user_id = p_user;
end $$;

-- Notifications and the email/SMS outbox -----------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  event text not null,
  title_bn text not null,
  title_en text not null,
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

-- Messages for the email/SMS provider. The text is encrypted, because it may hold a one-time code.
-- Only server functions can read this table.
create table app.outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  channel text not null check (channel in ('sms','email')),
  event text not null,
  body_enc bytea,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  attempts integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function app.queue_message(p_user uuid, p_channel text, p_event text, p_body text, p_expires timestamptz default null)
returns void
language sql security definer set search_path = pg_catalog, app, pg_temp as $$
  insert into app.outbox (user_id, channel, event, body_enc, expires_at)
  values (p_user, p_channel, p_event, app.encrypt(p_body), p_expires)
$$;

create function app.notify(p_user uuid, p_event text, p_bn text, p_en text, p_link text default '') returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_channel text;
begin
  if p_user is null then return; end if;
  insert into public.notifications (user_id, event, title_bn, title_en, link) values (p_user, p_event, p_bn, p_en, p_link);
  -- The setting maps each event to its channels, for example {"application_returned": ["sms"]}.
  for v_channel in select jsonb_array_elements_text(coalesce(app.setting('external_channels') -> p_event, '[]'::jsonb)) loop
    perform app.queue_message(p_user, v_channel, p_event, p_bn);
  end loop;
end $$;

-- Notifies all active admins.
create function app.notify_admins(p_event text, p_bn text, p_en text, p_link text default '') returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.notify(id, p_event, p_bn, p_en, p_link) from public.profiles where role = 'super_admin' and active
$$;

create function public.mark_notifications_read() returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and app.role() is not null
$$;

-- For the send-messages server function. Rows are claimed first, so two runs never send one twice.
create function public.claim_messages(p_limit integer)
returns table (id uuid, channel text, recipient text, body text)
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  update app.outbox o set status = 'failed', body_enc = null, updated_at = now()
   where o.status in ('queued','sending') and o.expires_at < now();
  return query
  with picked as (
    select o.id from app.outbox o
    where o.status = 'queued' or (o.status = 'sending' and o.attempts < 3 and o.updated_at < now() - interval '10 minutes')
    order by o.created_at limit least(greatest(p_limit, 1), 100) for update skip locked
  ), claimed as (
    update app.outbox o set status = 'sending', attempts = o.attempts + 1, updated_at = now()
    from picked where o.id = picked.id returning o.*
  )
  select c.id, c.channel,
         case when c.channel = 'sms' then app.decrypt(d.phone_enc) else u.email::text end,
         app.decrypt(c.body_enc)
  from claimed c join auth.users u on u.id = c.user_id left join app.personal_data d on d.user_id = c.user_id;
end $$;

-- The text is deleted once the message is sent or has failed for good.
create function public.finish_message(p_id uuid, p_ok boolean) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update app.outbox
     set status = case when p_ok then 'sent' when attempts >= 3 then 'failed' else 'queued' end,
         body_enc = case when p_ok or attempts >= 3 then null else body_enc end,
         updated_at = now()
   where id = p_id and status = 'sending'
$$;

-- One-time phone codes -----------------------------------------------------------------------

create table app.phone_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  purpose text not null check (purpose in ('verify','activate')),
  phone_hash text not null,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null default now() + interval '5 minutes',
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on app.phone_codes (user_id, created_at desc);

create function app.send_code(p_user uuid, p_purpose text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, extensions, pg_temp as $$
declare
  v_hash text;
  v_code text;
begin
  -- Locking this row makes requests wait their turn, so the rate limit cannot be raced.
  select phone_hash into v_hash from app.personal_data where user_id = p_user for update;
  if v_hash is null then perform app.fail('phone_missing'); end if;
  if (select count(*) from app.phone_codes where user_id = p_user and created_at > now() - interval '15 minutes') >= 3 then
    perform app.fail('too_many_codes');
  end if;
  update app.phone_codes set used_at = now() where user_id = p_user and used_at is null;
  -- Six digits from a secure random source.
  v_code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint & 2147483647) % 1000000)::text, 6, '0');
  insert into app.phone_codes (user_id, purpose, phone_hash, code_hash)
  values (p_user, p_purpose, v_hash, app.keyed_hash(p_user::text || ':' || v_code));
  perform app.queue_message(p_user, 'sms', 'phone_code', 'আপনার কোড ' || v_code || '। 5 মিনিটের মধ্যে ব্যবহার করুন।',
                            now() + interval '5 minutes');
end $$;

-- Returns TRUE if the code is right. It returns FALSE instead of failing, so that the
-- attempt count is saved. An error would roll the count back and allow unlimited guesses.
create function app.check_code(p_user uuid, p_purpose text, p_code text) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v app.phone_codes;
begin
  select c.* into v from app.phone_codes c join app.personal_data d on d.user_id = c.user_id and d.phone_hash = c.phone_hash
  where c.user_id = p_user and c.purpose = p_purpose and c.used_at is null and c.expires_at > now() and c.attempts < 5
  order by c.created_at desc limit 1 for update of c;
  if v.id is null then return false; end if;
  if v.code_hash = app.keyed_hash(p_user::text || ':' || translate(trim(coalesce(p_code, '')), '০১২৩৪৫৬৭৮৯', '0123456789')) then
    update app.phone_codes set used_at = now() where id = v.id;
    return true;
  end if;
  update app.phone_codes set attempts = attempts + 1 where id = v.id;
  return false;
end $$;

create function public.request_phone_code(p_user uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user();
begin
  if p_user <> v_me and not app.can_manage_person(p_user) then perform app.fail('access_denied'); end if;
  perform app.send_code(p_user, 'verify');
end $$;

-- When staff enter the landowner's code, it also confirms the landowner agreed to the legal text.
create function public.verify_phone_code(p_user uuid, p_code text, p_consent boolean) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user();
begin
  if p_user <> v_me and not app.can_manage_person(p_user) then perform app.fail('access_denied'); end if;
  if p_user <> v_me and p_consent is not true then perform app.fail('consent_required'); end if;
  if not app.check_code(p_user, 'verify', p_code) then return false; end if;
  update public.profiles set phone_verified_at = now() where id = p_user;
  if p_user <> v_me then
    insert into public.consents (user_id, legal_document_id, method, recorded_by)
    select p_user, l.id, 'assisted', v_me from app.current_legal() l on conflict do nothing;
  end if;
  return true;
end $$;

-- Accounts -------------------------------------------------------------------------------------

-- Every new login starts as a landowner. The role is never read from data sent by the user.
create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  insert into public.profiles (id, full_name, activated_at)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), now());
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- Called by the create-landowner function before it creates the login. The caller id comes
-- from a verified session token.
create function public.check_can_create_landowner(p_staff uuid, p_phone text) returns text
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v app.personal_data; v_phone text := app.normalize_phone(p_phone);
begin
  if not exists (select 1 from app.permissions(p_staff) where role in ('super_admin','staff') and 'land' = any (modules)) then
    perform app.fail('access_denied');
  end if;
  if exists (select 1 from app.personal_data where phone_hash = app.keyed_hash(v_phone)) then
    perform app.fail('phone_in_use');
  end if;
  return v_phone;
end $$;

-- Links a new login to the staff member and phone number. It only accepts a fresh landowner
-- login, so it cannot take over an existing account.
create function public.register_staff_created(p_staff uuid, p_user uuid, p_full_name text, p_phone text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform public.check_can_create_landowner(p_staff, p_phone);
  if length(trim(coalesce(p_full_name, ''))) < 2 then perform app.fail('name_required'); end if;
  update public.profiles
     set created_by = p_staff, activated_at = null, full_name = left(trim(p_full_name), 120)
   where id = p_user and role = 'landowner' and created_by is null
     and created_at > now() - interval '10 minutes'
     and not exists (select 1 from app.personal_data d where d.user_id = p_user)
     and not exists (select 1 from public.consents c where c.user_id = p_user);
  if not found then perform app.fail('not_found'); end if;
  perform app.store_phone(p_user, p_phone);
end $$;

-- If register_staff_created fails, this removes the unused profile so the login can be deleted.
-- It only works on a brand new profile with no data.
create function public.discard_new_profile(p_user uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  delete from public.profiles p
  where p.id = p_user and p.role = 'landowner' and p.created_by is null
    and p.created_at > now() - interval '10 minutes'
    and not exists (select 1 from app.personal_data d where d.user_id = p.id)
    and not exists (select 1 from public.consents c where c.user_id = p.id)
$$;

-- Activation lets the owner of the phone number claim a staff-created account.
-- The result is always the same, so nobody can use it to find out which numbers are registered.
create function public.request_activation(p_phone text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_user uuid; v_phone text := app.normalize_phone(p_phone);
begin
  select p.id into v_user from public.profiles p join app.personal_data d on d.user_id = p.id
  where d.phone_hash = app.keyed_hash(v_phone) and p.created_by is not null and p.activated_at is null and p.active;
  if v_user is null then return; end if;
  begin
    perform app.send_code(v_user, 'activate');
  exception when raise_exception then
    return; -- over the limit: stay silent
  end;
end $$;

-- Returns the user whose password may now be set, or NULL if the code is wrong.
create function public.complete_activation(p_phone text, p_code text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_user uuid; v_phone text := app.normalize_phone(p_phone);
begin
  select p.id into v_user from public.profiles p join app.personal_data d on d.user_id = p.id
  where d.phone_hash = app.keyed_hash(v_phone) and p.created_by is not null and p.activated_at is null and p.active;
  if v_user is null or not app.check_code(v_user, 'activate', p_code) then return null; end if;
  update public.profiles set activated_at = now(), phone_verified_at = coalesce(phone_verified_at, now()) where id = v_user;
  return v_user;
end $$;

-- If setting the password fails after the code was accepted, this lets the owner try again.
create function public.undo_activation(p_user uuid) returns void
language sql security definer set search_path = pg_catalog, public, app, pg_temp as $$
  update public.profiles set activated_at = null
  where id = p_user and created_by is not null and activated_at > now() - interval '5 minutes'
$$;

-- The current user, with the permissions that really apply.
create function public.my_profile() returns jsonb
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select jsonb_build_object(
    'id', p.id, 'full_name', p.full_name, 'role', p.role, 'queues', p.queues,
    'phone_verified_at', p.phone_verified_at, 'nid_verified_at', p.nid_verified_at,
    'has_phone', coalesce(d.phone_hash is not null, false), 'has_nid', coalesce(d.nid_hash is not null, false),
    'has_consent', app.has_consent(p.id, true),
    'can_pay_online', x.can_pay_online, 'can_pay_cash', x.can_pay_cash,
    'approval_threshold', x.approval_threshold, 'can_verify_cash', x.can_verify_cash, 'modules', x.modules)
  from public.profiles p cross join lateral app.permissions(p.id) x
  left join app.personal_data d on d.user_id = p.id
  where p.id = auth.uid() and p.active
$$;

-- Sets the role and permission overrides. A NULL override means "use the role default".
create function public.admin_update_user(p_user uuid, p_role text, p_active boolean, p_can_pay_online boolean,
  p_can_pay_cash boolean, p_threshold numeric, p_no_limit boolean, p_can_verify_cash boolean,
  p_modules text[], p_queues text[]) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid;
begin
  -- One change at a time, so two admins cannot demote each other at the same moment.
  perform pg_advisory_xact_lock(hashtext('admin_update_user'));
  v_me := app.require_admin();
  -- An admin cannot demote or deactivate themselves, so one active admin always remains.
  if p_user = v_me and (p_role <> 'super_admin' or p_active is not true) then perform app.fail('own_account'); end if;
  if p_threshold < 0 then perform app.fail('invalid_amount'); end if;
  update public.profiles set
    role = p_role, active = p_active, can_pay_online = p_can_pay_online, can_pay_cash = p_can_pay_cash,
    approval_threshold = p_threshold, no_approval_limit = coalesce(p_no_limit, false),
    can_verify_cash = p_can_verify_cash, modules = p_modules,
    queues = case when p_role = 'staff' then coalesce(p_queues, '{}') else '{}' end
  where id = p_user;
  if not found then perform app.fail('not_found'); end if;
end $$;

-- Creates the first admin. Run it once from the SQL editor. It fails if an admin already exists.
create function app.bootstrap_admin(p_email text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('bootstrap_admin'));
  if exists (select 1 from public.profiles where role = 'super_admin') then perform app.fail('admin_exists'); end if;
  update public.profiles p set role = 'super_admin' from auth.users u where u.id = p.id and lower(u.email) = lower(p_email);
  if not found then perform app.fail('not_found'); end if;
end $$;
