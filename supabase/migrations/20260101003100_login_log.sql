-- The audit log shows who logged in, when, and from which device (the owner's request, 2026-12-07).
-- The old audit records, personal data access records and unsent messages are cleared once, as the owner asked.

-- No foreign key, so a deleted user can still be deleted completely; their old logins stay without a name.
create table public.login_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid not null,
  device text not null default ''   -- the browser's own description of itself, cut to 300 characters
);
create index on public.login_log (at desc);
create trigger login_log_append_only before update or delete or truncate on public.login_log
  for each statement execute function app.block_change();
alter table public.login_log enable row level security;
create policy read on public.login_log for select to authenticated using (app.is_admin());
revoke all on public.login_log from public, anon, authenticated, service_role;
grant select on public.login_log to authenticated;

-- Last, so nothing above is left in the cleared log. The outbox and access records first, because deleting them is logged.
delete from app.outbox;
alter table public.pii_access_log disable trigger pii_log_append_only;
delete from public.pii_access_log;
alter table public.pii_access_log enable trigger pii_log_append_only;
alter table public.audit_log disable trigger audit_log_append_only;
delete from public.audit_log;
alter table public.audit_log enable trigger audit_log_append_only;
