-- The admin can delete any user (the owner's request, 2026-12-07).
-- - Someone with nothing recorded is deleted completely.
-- - Someone with payments, applications or other records keeps those records, so the accounts still add up. Their name,
--   phone, NID, bank details and login are deleted, they can never log in again, and they are left out of every list.
--   Their phone number and NID can be used again for a new account.
-- - The admin cannot delete themselves or another admin.

alter table public.profiles add column deleted_at timestamptz;

create function public.admin_delete_user(p_user uuid) returns text
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid; v public.profiles;
begin
  -- The same lock as changing a user, so a change and a delete never cross.
  perform pg_advisory_xact_lock(hashtext('admin_update_user'));
  v_me := app.require_admin();
  if p_user = v_me then perform app.fail('own_account'); end if;
  select * into v from public.profiles where id = p_user for update;
  if not found or v.deleted_at is not null then perform app.fail('not_found'); end if;
  if v.role = 'super_admin' then perform app.fail('admin_account'); end if;

  -- Completely, when nothing else refers to this person. Nothing refers to a person with "on delete cascade",
  -- so this can never take any other record with it.
  begin
    delete from app.personal_data where user_id = p_user;
    delete from public.profiles where id = p_user;
    delete from auth.users where id = p_user;
    return 'deleted';
  exception when foreign_key_violation then
    null; -- undone; the records stay, and only the person is deleted below
  end;

  delete from app.personal_data where user_id = p_user;
  -- The check first, so that clearing the name does not ask for the NID to be checked again.
  update public.profiles set nid_verified_at = null, nid_verified_by = null, phone_verified_at = null where id = p_user;
  update public.profiles set full_name = '', full_name_en = '', active = false, can_see_personal = false, deleted_at = now()
  where id = p_user;
  -- A login that can never match. Sessions and password codes go with it on the server.
  update auth.users set email = 'deleted-' || p_user::text || '@deleted.invalid', encrypted_password = null,
    raw_user_meta_data = '{}' where id = p_user;
  if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
  if to_regclass('auth.reset_codes') is not null then execute 'delete from auth.reset_codes where user_id = $1' using p_user; end if;
  return 'erased';
end $$;

revoke all on function public.admin_delete_user(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_delete_user(uuid) to authenticated;
