-- Personal details are masked in notes and the audit log. Seeing them in full needs a separate permission.
-- Each construction step also records the signer's role.

-- Masking ------------------------------------------------------------------------------------------------
-- Covers English and Bangla digits, with or without single spaces or hyphens. The last 4 digits stay visible.
--   * Bangladeshi mobile numbers
--   * any number with 10 to 19 digits: NIDs, bank accounts and cards
--   * the same numbers written in two long groups, or in three or more groups of 3 to 6 digits. Dates are not changed, because their groups are shorter.
--   * email addresses, except the first letter

create function app.mask_text(p text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(p,
    '(?<![0-9০-৯])(?:\+?(?:88|৮৮)[ -]?)?[0০][ -]?[1১][3-9৩-৯](?:[ -]?[0-9০-৯]){4}((?:[ -]?[0-9০-৯]){4})(?![0-9০-৯])', '****\1', 'g'),
    '(?<![0-9০-৯])[0-9০-৯]{6,15}([0-9০-৯]{4})(?![0-9০-৯])', '****\1', 'g'),
    '(?<![0-9০-৯])[0-9০-৯]{3,6}(?:[ -][0-9০-৯]{3,6}){1,3}[ -][0-9০-৯]{0,2}([0-9০-৯]{4})(?![0-9০-৯])', '****\1', 'g'),
    '(?<![0-9০-৯])[0-9০-৯]{5,9}[ -][0-9০-৯]{1,5}([0-9০-৯]{4})(?![0-9০-৯])', '****\1', 'g'),
    '([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+\.)', '\1***@\2', 'g')
$$;

-- Masks the text in a JSON value, at any depth. Ids, file paths and links only look like numbers, so they stay as they are.
create function app.mask_json(p jsonb) returns jsonb
language plpgsql immutable set search_path = pg_catalog, app, pg_temp as $$
begin
  case jsonb_typeof(p)
  when 'string' then return case when p #>> '{}' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p else to_jsonb(app.mask_text(p #>> '{}')) end;
  when 'array' then return (select coalesce(jsonb_agg(app.mask_json(x) order by n), '[]') from jsonb_array_elements(p) with ordinality as t(x, n));
  when 'object' then return (select coalesce(jsonb_object_agg(key, case
      when key ~ '^(id|path|link|sha256|.*_(id|key|by|at|sha256))$' then value else app.mask_json(value) end), '{}') from jsonb_each(p));
  else return p;
  end case;
end $$;

create or replace function app.redact(p jsonb) returns jsonb
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select app.mask_json(coalesce(jsonb_object_agg(key,
    case when value <> 'null'::jsonb and (key like '%\_enc' or key like '%\_hash')
         then '"[hidden]"'::jsonb else value end), '{}'::jsonb))
  from jsonb_each(p)
$$;

-- Masks the named columns before they are saved, whichever function saves them.
create function app.mask_columns() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
declare v jsonb := to_jsonb(new); c text;
begin
  foreach c in array tg_argv loop
    if v ->> c is not null then v := jsonb_set(v, array[c], to_jsonb(app.mask_text(v ->> c))); end if;
  end loop;
  return jsonb_populate_record(new, v);
end $$;

-- Every note, reason, question, answer and diary entry. Receipt, invoice and transaction numbers are kept whole,
-- because they are needed to match payments.
do $$
declare t record;
begin
  for t in
    select c.table_name as name, string_agg(quote_literal(c.column_name), ',') as cols
    from information_schema.columns c join information_schema.tables b using (table_schema, table_name)
    where c.table_schema = 'public' and b.table_type = 'BASE TABLE' and c.data_type = 'text' and c.is_generated = 'NEVER' and c.table_name <> 'audit_log'
      and (c.column_name ~ '(^|_)(note|notes|reason)(_bn|_en)?$' or (c.table_name = 'build_diary' and c.column_name in ('body','body_en'))
           or (c.table_name = 'soil_questions' and c.column_name in ('question','answer')))
    group by c.table_name
  loop
    execute format('create trigger aa_mask before insert or update on public.%I for each row execute function app.mask_columns(%s)', t.name, t.cols);
  end loop;
end $$;

-- Notes saved earlier are masked too. Records that can only be added to are not changed.
-- No history is rewritten: each change is in the audit log, with both values masked.
do $$
declare c record;
begin
  for c in
    select distinct t.event_object_table as name from information_schema.triggers t
    where t.trigger_schema = 'public' and t.trigger_name = 'aa_mask' and t.event_object_table in
      ('land_applications','site_visits','offers','offer_bookings','files','soil_reports','soil_questions','property_agreements',
       'build_requests','build_quotes','build_bills')
  loop
    execute (select format('update public.%I set %s where %s', c.name,
        string_agg(format('%I = %I', col, col), ', '), string_agg(format('%I is distinct from app.mask_text(%I)', col, col), ' or '))
      from (select a.attname as col from pg_attribute a join pg_class k on k.oid = a.attrelid join pg_namespace n on n.oid = k.relnamespace
            where n.nspname = 'public' and k.relname = c.name and a.atttypid = 'text'::regtype and not a.attisdropped
              and (a.attname ~ '(^|_)(note|notes|reason)(_bn|_en)?$' or (c.name = 'soil_questions' and a.attname in ('question','answer')))) x);
  end loop;
end $$;

-- Permission to see personal details in full ------------------------------------------------------------------------------
-- It starts off for everyone. The account that opens without a password can never have it.

alter table public.profiles add column can_see_personal boolean not null default false;

-- Anyone who stops being an active admin loses it, and must be given it again later.
create function app.drop_personal_access() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.role <> 'super_admin' or not new.active then new.can_see_personal := false; end if;
  return new;
end $$;
create trigger drop_personal_access before insert or update on public.profiles for each row execute function app.drop_personal_access();

create function app.can_see_personal() returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() and exists (select 1 from public.profiles where id = auth.uid() and active and can_see_personal)
$$;

-- Another admin must give this permission. If there is only one admin, they can give it to themselves. Either
-- way it needs a reason and is logged.
create function public.set_personal_access(p_user uuid, p_allowed boolean, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin(); v_reason text := trim(coalesce(p_reason, ''));
begin
  perform pg_advisory_xact_lock(hashtext('admin_update_user'));
  if p_allowed is null then perform app.fail('invalid_value'); end if;
  if length(v_reason) not between 3 and 300 then perform app.fail('reason_required'); end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'super_admin' and active) then perform app.fail('not_found'); end if;
  if p_allowed and exists (select 1 from auth.users where id = p_user and email = 'admin@button.invalid') then
    perform app.fail('password_first');
  end if;
  if p_allowed and p_user = v_me and exists (select 1 from public.profiles where role = 'super_admin' and active and id <> v_me) then
    perform app.fail('another_admin');
  end if;
  insert into public.pii_access_log (viewer, subject, what, reason)
  values (v_me, p_user, case when p_allowed then 'permission given' else 'permission removed' end, v_reason);
  update public.profiles set can_see_personal = p_allowed where id = p_user;
end $$;

-- Shows one detail. The log entry is saved before the value is returned.
create function public.reveal_personal(p_user uuid, p_field text, p_reason text) returns text
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v_reason text := trim(coalesce(p_reason, '')); v text;
begin
  if p_field is null or p_field not in ('phone','nid','bank','email') then perform app.fail('invalid_value'); end if;
  if p_user is distinct from v_me then
    if not app.can_see_personal() then perform app.fail('personal_denied'); end if;
    if length(v_reason) not between 3 and 300 then perform app.fail('reason_required'); end if;
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then perform app.fail('not_found'); end if;
  insert into public.pii_access_log (viewer, subject, what, reason) values (v_me, p_user, p_field, coalesce(nullif(v_reason, ''), 'own profile'));
  if p_field = 'email' then
    select email into v from auth.users where id = p_user and email not like '%.invalid';
  else
    select app.decrypt(case p_field when 'phone' then phone_enc when 'nid' then nid_enc else bank_enc end) into v
    from app.personal_data where user_id = p_user;
  end if;
  return v;
end $$;

-- People can still read all of their own details. Anyone else's need the permission.
create or replace function public.read_personal_data(p_user uuid, p_reason text)
returns table (phone text, nid text, bank text)
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user();
begin
  if p_user is distinct from v_me and not app.can_see_personal() then perform app.fail('personal_denied'); end if;
  if p_user <> v_me and length(trim(coalesce(p_reason, ''))) < 3 then perform app.fail('reason_required'); end if;
  insert into public.pii_access_log (viewer, subject, what, reason)
  values (v_me, p_user, 'phone, nid, bank', coalesce(nullif(trim(p_reason), ''), 'own profile'));
  return query select app.decrypt(d.phone_enc), app.decrypt(d.nid_enc), app.decrypt(d.bank_enc)
               from app.personal_data d where d.user_id = p_user;
end $$;

-- Masked details for the list of users, such as +880*****678, ****7890 and t***@example.com.
create function public.masked_people()
returns table (id uuid, phone text, nid text, email text)
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  return query select p.id,
    '+880*****' || right(app.decrypt(d.phone_enc), 3), '****' || right(app.decrypt(d.nid_enc), 4),
    (select regexp_replace(u.email, '^(.)[^@]*', '\1***') from auth.users u where u.id = p.id and u.email not like '%.invalid')::text
  from public.profiles p left join app.personal_data d on d.user_id = p.id;
end $$;

-- The picture of an NID shows its number, so it follows the same rule. Staff can still open the NID pictures of
-- customers whose accounts they created.
alter function app.can_read_file(text, uuid) rename to can_read_file_1600;
create function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind = 'nid' then p_ref = auth.uid() or (case when app.is_admin() then app.can_see_personal() else app.can_manage_person(p_ref) end)
              else app.can_read_file_1600(p_kind, p_ref) end
$$;

-- A policy remembers the function itself, not its name, so it must be pointed at the new one.
drop policy read on public.files;
create policy read on public.files for select to authenticated using (app.can_read_file(kind, ref_id));

-- Nobody can confirm an NID they are not allowed to see.
alter function public.verify_nid(uuid) set schema app;
alter function app.verify_nid(uuid) rename to confirm_nid;
create function public.verify_nid(p_user uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if app.is_admin() and p_user is distinct from auth.uid() and not app.can_see_personal() then perform app.fail('personal_denied'); end if;
  perform app.confirm_nid(p_user);
end $$;

-- Construction steps ----------------------------------------------------------------------------------------------------------
-- Each new signature also needs the signer's role, such as "Structural engineer". Older ones cannot be changed, so theirs stays empty.

alter table public.build_gate_signs add column signed_role text not null default '' check (length(signed_role) <= 120);
alter function public.sign_build_gate(uuid, text, date, text, text, text) set schema app;
alter function app.sign_build_gate(uuid, text, date, text, text, text) rename to sign_gate;
create function app.check_gate_role() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  new.signed_role := trim(coalesce(nullif(new.signed_role, ''), current_setting('erp.gate_role', true), ''));
  if length(new.signed_role) < 2 then perform app.fail('gate_sign_missing'); end if;
  return new;
end $$;
create trigger a_check_role before insert on public.build_gate_signs for each row execute function app.check_gate_role();
create function public.sign_build_gate(p_project uuid, p_gate text, p_day date, p_signed_by text, p_role text, p_license text, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  if length(trim(coalesce(p_role, ''))) not between 2 and 120 then perform app.fail('gate_sign_missing'); end if;
  perform set_config('erp.gate_role', trim(p_role), true);   -- only for this transaction
  perform app.sign_gate(p_project, p_gate, p_day, p_signed_by, p_license, p_note);
  perform set_config('erp.gate_role', '', true);
end $$;

-- Access -------------------------------------------------------------------------------------------------------------------------

revoke all on function
  app.mask_text(text), app.mask_json(jsonb), app.mask_columns(), app.drop_personal_access(), app.can_see_personal(), app.can_read_file_1600(text, uuid),
  app.can_read_file(text, uuid), app.confirm_nid(uuid), app.check_gate_role(), app.sign_gate(uuid, text, date, text, text, text),
  public.set_personal_access(uuid, boolean, text), public.reveal_personal(uuid, text, text), public.masked_people(),
  public.verify_nid(uuid), public.sign_build_gate(uuid, text, date, text, text, text, text)
from public, anon, authenticated, service_role;
grant execute on function
  app.can_read_file(text, uuid), public.set_personal_access(uuid, boolean, text), public.reveal_personal(uuid, text, text),
  public.masked_people(), public.verify_nid(uuid), public.sign_build_gate(uuid, text, date, text, text, text, text)
to authenticated;
