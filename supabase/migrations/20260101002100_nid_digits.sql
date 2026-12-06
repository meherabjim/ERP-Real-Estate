-- The owner's brief allows a 10 or 13 digit NID only (decided again on 2026-12-02). New 17-digit NIDs are refused.
-- NIDs already saved are not changed or removed. The original function keeps every other check; this one adds the
-- stricter length first, so nothing is saved when it fails.

alter function public.save_personal_data(uuid, text, text, text, text) set schema app;
alter function app.save_personal_data(uuid, text, text, text, text) rename to save_personal_data_2000;

create function public.save_personal_data(p_user uuid, p_full_name text, p_phone text, p_nid text, p_bank text)
returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  -- The same clean-up as the original: Bangla digits become 0-9, and spaces and dashes are removed.
  v_nid text := regexp_replace(translate(coalesce(p_nid, ''), '০১২৩৪৫৬৭৮৯', '0123456789'), '[\s-]', '', 'g');
begin
  if v_nid <> '' and v_nid !~ '^([0-9]{10}|[0-9]{13})$' then perform app.fail('invalid_nid'); end if;
  perform app.save_personal_data_2000(p_user, p_full_name, p_phone, p_nid, p_bank);
end $$;

revoke all on function app.save_personal_data_2000(uuid, text, text, text, text), public.save_personal_data(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.save_personal_data(uuid, text, text, text, text) to authenticated;
