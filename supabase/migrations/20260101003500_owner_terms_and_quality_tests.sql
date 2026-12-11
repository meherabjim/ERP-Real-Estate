-- 1. A landowner who wants to build together can say what they expect: their share of the flats and the
--    signing money. Both are optional, and only a starting point for talks.
-- 2. A site can record its quality tests: concrete strength, slump, rebar strength, pile load test and brick
--    strength. Each result is checked against the engineer's limit. A wrong entry is cancelled with a reason,
--    like a diary entry, and stays on record.

-- Landowner's expectations ---------------------------------------------------------------------------------

insert into public.form_fields (key, label_bn, label_en, type, options, required, sort) values
  ('owner_share_pct', 'যৌথ নির্মাণে আপনার প্রত্যাশিত অংশ (ফ্ল্যাটের %)', 'Your expected share of the flats if built together (%)', 'number', '[]', false, 73),
  ('signing_money',   'যৌথ নির্মাণে প্রত্যাশিত সাইনিং মানি (টাকা)',     'Expected signing money if built together (BDT)',        'number', '[]', false, 74)
on conflict (key) do nothing;
update public.form_fields set max_value = 100 where key = 'owner_share_pct' and max_value is null;
update public.form_fields set max_value = 10000000000 where key = 'signing_money' and max_value is null;

insert into public.checklist_items (key, label_bn, label_en, type, required, sort) values
  ('below_road', 'জমি কি রাস্তার চেয়ে নিচু (মাটি ভরাট লাগবে)?', 'Is the land lower than the road (filling needed)?', 'yes_no', false, 35),
  ('neighbours', 'পাশের ভবনের দূরত্ব ও অবস্থা', 'Distance to and state of the next buildings', 'text', false, 55)
on conflict (key) do nothing;

-- Quality tests --------------------------------------------------------------------------------------------

create table public.build_tests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.build_plans (project_id),
  day date not null,                                   -- the day the result came
  kind text not null check (kind in ('concrete','slump','rebar','pile_load','brick')),
  part text not null check (length(trim(part)) between 2 and 160),       -- where the sample came from
  age_days integer check (age_days between 1 and 120),                  -- concrete only: 7, 28 and so on
  lowest numeric(10,2) check (lowest >= 0),
  highest numeric(10,2) check (highest >= 0),
  result numeric(10,2) not null check (result >= 0),
  lab text not null default '' check (length(lab) <= 160),
  note text not null default '' check (length(note) <= 500),
  passed boolean generated always as ((lowest is null or result >= lowest) and (highest is null or result <= highest)) stored,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id),
  cancel_note text not null default '' check (length(cancel_note) <= 500),
  request_key uuid not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check (lowest is not null or highest is not null),
  check (lowest is null or highest is null or lowest <= highest),
  check ((age_days is null) = (kind <> 'concrete')),
  check ((cancelled_at is null) = (cancelled_by is null) and (cancelled_at is null or cancel_note <> ''))
);
create index on public.build_tests (project_id, day);

-- Like a diary entry, a test can only be cancelled, and only once. `passed` is worked out after this check runs.
create function app.protect_test() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if tg_op = 'DELETE' then perform app.fail('append_only'); end if;
  if old.cancelled_at is not null
     or (to_jsonb(new) - 'cancelled_at' - 'cancelled_by' - 'cancel_note' - 'passed')
        <> (to_jsonb(old) - 'cancelled_at' - 'cancelled_by' - 'cancel_note' - 'passed') then
    perform app.fail('append_only');
  end if;
  return new;
end $$;
revoke all on function app.protect_test() from public, anon, authenticated, service_role;
create trigger protect_test before update or delete on public.build_tests for each row execute function app.protect_test();
create trigger a_check_right before insert on public.build_tests for each row execute function app.check_work_right();
create trigger aa_mask before insert or update on public.build_tests for each row execute function app.mask_columns('note', 'cancel_note');
create trigger audit after insert or update or delete on public.build_tests for each row execute function app.audit();
alter table public.build_tests enable row level security;
revoke all on public.build_tests from public, anon, authenticated;
grant select on public.build_tests to authenticated;
create policy read on public.build_tests for select to authenticated using (app.build_can(project_id, 'work') or app.build_can(project_id, 'certify'));

create function public.add_build_test(p_project uuid, p_day date, p_kind text, p_part text, p_age integer,
  p_lowest numeric, p_highest numeric, p_result numeric, p_lab text, p_note text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_plan public.build_plans := app.lock_build(p_project); v_id uuid;
begin
  select id into v_id from public.build_tests where request_key = p_request_key and project_id = p_project;
  if v_id is not null then return v_id; end if;
  -- A result can come after its month is closed, so only the date itself is checked.
  if p_day is null or p_day < v_plan.starts_on or p_day > (now() at time zone 'Asia/Dhaka')::date then perform app.fail('invalid_date'); end if;
  if p_kind is null or p_kind not in ('concrete','slump','rebar','pile_load','brick') then perform app.fail('invalid_value'); end if;
  if length(trim(coalesce(p_part, ''))) < 2 then perform app.fail('test_part_required'); end if;
  if p_lowest is null and p_highest is null then perform app.fail('test_limit_required'); end if;
  if p_result is null or p_result < 0 or p_lowest < 0 or p_highest < 0 or p_lowest > p_highest then perform app.fail('invalid_number'); end if;
  if (p_kind = 'concrete') <> (p_age is not null) then perform app.fail('test_age_required'); end if;
  insert into public.build_tests (project_id, day, kind, part, age_days, lowest, highest, result, lab, note, request_key, created_by)
  values (p_project, p_day, p_kind, trim(p_part), p_age, p_lowest, p_highest, p_result, trim(coalesce(p_lab, '')), trim(coalesce(p_note, '')),
          p_request_key, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Only an admin cancels a test, with a reason.
create function public.cancel_build_test(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_admin();
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then perform app.fail('reason_required'); end if;
  update public.build_tests set cancelled_at = now(), cancelled_by = v_me, cancel_note = trim(p_reason)
  where id = p_id and cancelled_at is null;
  if not found then perform app.fail('not_found'); end if;
end $$;

revoke all on function public.add_build_test(uuid, date, text, text, integer, numeric, numeric, numeric, text, text, uuid),
  public.cancel_build_test(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.add_build_test(uuid, date, text, text, integer, numeric, numeric, numeric, text, text, uuid),
  public.cancel_build_test(uuid, text) to authenticated;
