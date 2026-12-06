-- Running a construction project: what was bought, used, done and paid, and reports for any period.
--
-- Costs, material use and supplier payments are never changed or deleted. A mistake is corrected
-- with an opposite entry and a reason. Once a month is closed, its numbers can never change.

-- Items -------------------------------------------------------------------------------------------

create table public.build_items (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  category text not null check (category in ('material','labour','equipment','service','fee','other')),
  label_bn text not null check (length(trim(label_bn)) between 1 and 120),
  label_en text not null check (length(trim(label_en)) between 1 and 120),
  unit_bn text not null check (length(trim(unit_bn)) between 1 and 40),
  unit_en text not null check (length(trim(unit_en)) between 1 and 40),
  sort integer not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.build_items (key, category, label_bn, label_en, unit_bn, unit_en, sort) values
  -- The first six use the same keys and units as the building estimate, so they can be compared.
  ('cement',    'material', 'সিমেন্ট (50 কেজি)', 'Cement (50 kg)', 'ব্যাগ', 'bags', 10),
  ('sand',      'material', 'বালি', 'Sand', 'ঘনমিটার', 'm³', 20),
  ('stone',     'material', 'পাথর কুচি', 'Stone chips', 'ঘনমিটার', 'm³', 30),
  ('steel',     'material', 'রড', 'Steel rod', 'কেজি', 'kg', 40),
  ('bricks',    'material', 'ইট', 'Bricks', 'টি', 'pcs', 50),
  ('tiles',     'material', 'টাইলস', 'Tiles', 'বর্গমিটার', 'm²', 60),
  ('wire',      'material', 'রড বাঁধার তার', 'Binding wire', 'কেজি', 'kg', 70),
  ('pipes',     'material', 'পানির পাইপ', 'Water pipes', 'মিটার', 'm', 80),
  ('cables',    'material', 'বিদ্যুতের তার', 'Electric cable', 'মিটার', 'm', 90),
  ('sanitary',  'material', 'স্যানিটারি ফিটিংস', 'Sanitary fittings', 'সেট', 'sets', 100),
  ('doors',     'material', 'দরজা', 'Doors', 'টি', 'pcs', 110),
  ('windows',   'material', 'জানালা ও গ্রিল', 'Windows and grilles', 'বর্গমিটার', 'm²', 120),
  ('paint',     'material', 'রং', 'Paint', 'লিটার', 'litres', 130),
  ('mistri',    'labour', 'রাজমিস্ত্রি', 'Masons', 'জন-দিন', 'person-days', 210),
  ('helper',    'labour', 'হেলপার', 'Helpers', 'জন-দিন', 'person-days', 220),
  ('rod_crew',  'labour', 'রড মিস্ত্রি', 'Rod workers', 'জন-দিন', 'person-days', 230),
  ('fitters',   'labour', 'প্লাম্বার ও ইলেকট্রিশিয়ান', 'Plumbers and electricians', 'জন-দিন', 'person-days', 240),
  ('painters',  'labour', 'রং মিস্ত্রি', 'Painters', 'জন-দিন', 'person-days', 250),
  ('piling_rig','equipment', 'পাইলিং মেশিন ভাড়া', 'Piling rig hire', 'দিন', 'days', 310),
  ('mixer',     'equipment', 'মিক্সার মেশিন ভাড়া', 'Concrete mixer hire', 'দিন', 'days', 320),
  ('shuttering','equipment', 'শাটারিং ভাড়া', 'Shuttering hire', 'দিন', 'days', 330),
  ('design',    'service', 'নকশা ও প্রকৌশলীর ফি', 'Design and engineering', 'কাজ', 'jobs', 410),
  ('testing',   'service', 'মাটি ও মালামাল পরীক্ষা', 'Soil and material tests', 'পরীক্ষা', 'tests', 420),
  ('transport', 'service', 'পরিবহন', 'Transport', 'ট্রিপ', 'trips', 430),
  ('approvals', 'fee', 'রাজউক ও সরকারি ফি', 'RAJUK and government fees', 'ফি', 'fees', 510),
  ('site_costs','other', 'সাইটের অন্যান্য খরচ', 'Other site costs', 'বার', 'times', 610);

-- Plans, people and stages --------------------------------------------------------------------------

create table public.build_plans (
  project_id uuid primary key references public.projects (id),
  status text not null default 'running' check (status in ('running','paused','finished')),
  starts_on date not null,
  ends_on date not null,
  budget jsonb not null default '{}' check (jsonb_typeof(budget) = 'object'),    -- amount by category
  planned jsonb not null default '{}' check (jsonb_typeof(planned) = 'object'),  -- quantity by item
  closed_through date,        -- nothing can be added or changed on or before this date
  revision integer not null default 1,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

-- Staff work only on the projects an admin gives them.
create table public.build_team (
  project_id uuid not null references public.build_plans (project_id),
  user_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

-- The ten steps, in order. None can be skipped, and a signed step can never be changed.
create function app.build_gates() returns text[]
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select array['papers','survey','soil_test','architect','settlement','structure','rajuk','site_ready','piling','ground_floor']
$$;

create table public.build_gate_signs (
  project_id uuid not null references public.build_plans (project_id),
  gate text not null check (gate in ('papers','survey','soil_test','architect','settlement','structure','rajuk','site_ready','piling','ground_floor')),
  signed_on date not null,
  signed_by text not null check (length(trim(signed_by)) between 2 and 160),
  license_no text not null check (length(trim(license_no)) between 2 and 80),  -- or a file or approval number
  note text not null default '' check (length(note) <= 1000),
  recorded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (project_id, gate)
);

create table public.build_stages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.build_plans (project_id),
  name_bn text not null check (length(trim(name_bn)) between 2 and 120),
  name_en text not null check (length(trim(name_en)) between 2 and 120),
  -- Work on this stage cannot start before this step is signed.
  needs_gate text not null check (needs_gate in ('rajuk','site_ready','piling','ground_floor')),
  weight numeric(6,2) not null check (weight > 0 and weight <= 100),   -- its share of the whole project's progress
  starts_on date not null,
  ends_on date not null,
  sort integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index on public.build_stages (project_id);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  name_en text not null default '' check (length(name_en) <= 160),
  active boolean not null default true,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Entries ----------------------------------------------------------------------------------------------

create sequence app.build_cost_seq;

create table public.build_costs (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'EXP-' || lpad(nextval('app.build_cost_seq')::text, 6, '0'),
  project_id uuid not null references public.build_plans (project_id),
  day date not null,
  item_key text not null references public.build_items (key),
  stage_id uuid references public.build_stages (id),
  supplier_id uuid references public.suppliers (id),    -- none means it was paid in full on the same day
  quantity numeric(14,3) not null,
  unit_price numeric(14,2) not null check (unit_price >= 0),
  amount numeric(16,2) generated always as (round(quantity * unit_price, 2)) stored,
  invoice_no text not null default '' check (length(invoice_no) <= 80),
  note text not null default '' check (length(note) <= 500),
  reverses uuid unique references public.build_costs (id),
  request_key uuid not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check ((reverses is null and quantity > 0) or (reverses is not null and quantity < 0 and note <> ''))
);
create index on public.build_costs (project_id, day);

create table public.build_usage (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.build_plans (project_id),
  day date not null,
  item_key text not null references public.build_items (key),
  stage_id uuid not null references public.build_stages (id),
  quantity numeric(14,3) not null,
  note text not null default '' check (length(note) <= 500),
  reverses uuid unique references public.build_usage (id),
  request_key uuid not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check ((reverses is null and quantity > 0) or (reverses is not null and quantity < 0 and note <> ''))
);
create index on public.build_usage (project_id, day);

-- Money paid to suppliers. Paying more than is owed is an advance.
create table public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.build_plans (project_id),
  supplier_id uuid not null references public.suppliers (id),
  day date not null,
  amount numeric(16,2) not null,
  paid_by text not null check (paid_by in ('cash','bank','mobile','cheque')),
  -- A bank, cheque or mobile transaction number. Never a card or wallet number.
  reference text not null default '' check (length(reference) <= 120),
  note text not null default '' check (length(note) <= 500),
  reverses uuid unique references public.supplier_payments (id),
  request_key uuid not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check ((reverses is null and amount > 0) or (reverses is not null and amount < 0 and note <> ''))
);
create index on public.supplier_payments (project_id, day);

-- What was done each day. A wrong entry is cancelled with a reason, and stays on record.
create table public.build_diary (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.build_plans (project_id),
  day date not null,
  stage_id uuid references public.build_stages (id),
  body text not null check (length(trim(body)) between 3 and 2000),
  body_en text not null default '' check (length(body_en) <= 2000),
  workers integer check (workers between 0 and 5000),
  progress numeric(5,2) check (progress between 0 and 100),    -- how much of the stage is done
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id),
  cancel_note text not null default '' check (length(cancel_note) <= 500),
  request_key uuid not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  check (progress is null or stage_id is not null),
  check ((cancelled_at is null) = (cancelled_by is null) and (cancelled_at is null or cancel_note <> ''))
);
create index on public.build_diary (project_id, day);

do $$
declare t text;
begin
  foreach t in array array['build_costs','build_usage','supplier_payments','build_gate_signs'] loop
    execute format('create trigger append_only before update or delete or truncate on public.%I
                    for each statement execute function app.block_change()', t);
  end loop;
end $$;

-- A diary entry can only be cancelled, and only once.
create function app.protect_diary() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if tg_op = 'DELETE' then perform app.fail('append_only'); end if;
  if old.cancelled_at is not null
     or (to_jsonb(new) - 'cancelled_at' - 'cancelled_by' - 'cancel_note')
        <> (to_jsonb(old) - 'cancelled_at' - 'cancelled_by' - 'cancel_note') then
    perform app.fail('append_only');
  end if;
  return new;
end $$;
create trigger protect_diary before update or delete on public.build_diary for each row execute function app.protect_diary();

-- Changing a unit or category would change what every earlier quantity means.
create function app.protect_build_item() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if new.key <> old.key then perform app.fail('access_denied'); end if;
  if (new.category, new.unit_bn, new.unit_en) is distinct from (old.category, old.unit_bn, old.unit_en)
     and (old.key in ('cement','sand','stone','steel','bricks','tiles')
          or exists (select 1 from public.build_costs where item_key = old.key)
          or exists (select 1 from public.build_plans where planned ? old.key)) then
    perform app.fail('item_in_use');
  end if;
  return new;
end $$;
create trigger protect_item before update on public.build_items for each row execute function app.protect_build_item();

-- Access rules -------------------------------------------------------------------------------------------

create function app.in_build_team(p_project uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce(app.role() = 'staff', false) and app.has_module('construction')
     and exists (select 1 from public.build_team where project_id = p_project and user_id = auth.uid())
$$;

create function app.can_edit_build(p_project uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or app.in_build_team(p_project)
$$;

-- As before, and staff on the project's team can see it too.
create or replace function app.can_see_project(p_project uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or app.in_build_team(p_project) or (app.role() is not null and exists (
    select 1 from public.projects p where p.id = p_project and (
      p.published
      or exists (select 1 from public.project_members m where m.project_id = p.id and m.user_id = auth.uid())
      or exists (select 1 from public.land_applications a where a.project_id = p.id and a.owner_id = auth.uid()))))
$$;

-- Locks the project's plan, so checks and entries run one at a time.
create function app.lock_build(p_project uuid) returns public.build_plans
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v public.build_plans;
begin
  perform app.require_user();
  if not app.can_edit_build(p_project) then perform app.fail('access_denied'); end if;
  select * into v from public.build_plans where project_id = p_project for update;
  if v.project_id is null then perform app.fail('build_not_started'); end if;
  return v;
end $$;

create function app.check_build_day(p_plan public.build_plans, p_day date) returns void
language plpgsql stable set search_path = pg_catalog, app, pg_temp as $$
begin
  if p_day is null or p_day < date '2000-01-01' or p_day > (now() at time zone 'Asia/Dhaka')::date then
    perform app.fail('invalid_date');
  end if;
  if p_day <= p_plan.closed_through then perform app.fail('month_closed'); end if;
end $$;

-- Building work needs a running project and the stage's step to be signed by that day.
create function app.check_build_work(p_plan public.build_plans, p_stage uuid, p_day date) returns void
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_gate text;
begin
  if p_plan.status <> 'running' then perform app.fail('build_not_running'); end if;
  select needs_gate into v_gate from public.build_stages where id = p_stage and project_id = p_plan.project_id;
  if v_gate is null then perform app.fail('stage_required'); end if;
  if not exists (select 1 from public.build_gate_signs
                 where project_id = p_plan.project_id and gate = v_gate and signed_on <= p_day) then
    perform app.fail('gate_missing', v_gate);
  end if;
end $$;

-- On every day so far, the total bought must be at least the total used.
create function app.check_stock(p_project uuid, p_item text) returns void
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if exists (
    select 1 from (
      select sum(sum(q)) over (order by day) as balance from (
        select day, quantity as q from public.build_costs where project_id = p_project and item_key = p_item
        union all
        select day, -quantity from public.build_usage where project_id = p_project and item_key = p_item) x
      group by day) b
    where balance < 0) then
    perform app.fail('stock_short', p_item);
  end if;
end $$;

-- Plan functions -------------------------------------------------------------------------------------------

-- Starts managing a project, or changes its plan. A new plan gets a usual set of stages, which can be changed.
create function public.save_build_plan(p_project uuid, p_revision integer, p_starts date, p_ends date,
  p_status text, p_budget jsonb, p_planned jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_admin();
  v public.build_plans;
  v_days integer := p_ends - p_starts;
begin
  if not exists (select 1 from public.projects where id = p_project) then perform app.fail('not_found'); end if;
  if p_starts is null or p_ends is null or p_ends < p_starts or p_starts < date '2000-01-01' or v_days > 7305 then
    perform app.fail('invalid_date');
  end if;
  if jsonb_typeof(p_budget) is distinct from 'object' or jsonb_typeof(p_planned) is distinct from 'object'
     or exists (select 1 from jsonb_each(p_budget) b
                where b.key not in ('material','labour','equipment','service','fee','other')
                   or jsonb_typeof(b.value) <> 'number' or (b.value #>> '{}')::numeric not between 0 and 1e13)
     or exists (select 1 from jsonb_each(p_planned) q
                where not exists (select 1 from public.build_items i where i.key = q.key and i.category = 'material')
                   or jsonb_typeof(q.value) <> 'number' or (q.value #>> '{}')::numeric not between 0 and 1e10) then
    perform app.fail('invalid_value');
  end if;

  select * into v from public.build_plans where project_id = p_project for update;
  if v.project_id is null then
    insert into public.build_plans (project_id, starts_on, ends_on, budget, planned, created_by)
    values (p_project, p_starts, p_ends, p_budget, p_planned, v_me);
    -- These shares and dates are only a starting point.
    insert into public.build_stages (project_id, name_bn, name_en, needs_gate, weight, starts_on, ends_on, sort)
    select p_project, x.bn, x.en, x.gate, x.weight, p_starts + (v_days * x.a)::integer, p_starts + (v_days * x.b)::integer, x.n * 10
    from (values
      (1, 'সাইট প্রস্তুতি', 'Site preparation', 'rajuk', 4, 0.00, 0.06),
      (2, 'পাইলিং', 'Piling', 'site_ready', 14, 0.06, 0.18),
      (3, 'ফাউন্ডেশন ও নিচতলা', 'Foundation and ground floor', 'piling', 14, 0.18, 0.32),
      (4, 'ওপরের তলার কাঠামো', 'Upper floor structure', 'ground_floor', 28, 0.32, 0.62),
      (5, 'গাঁথনি ও প্লাস্টার', 'Brickwork and plaster', 'ground_floor', 14, 0.50, 0.75),
      (6, 'পানি ও বিদ্যুতের কাজ', 'Plumbing and electrical', 'ground_floor', 10, 0.60, 0.85),
      (7, 'টাইলস, দরজা ও রং', 'Tiles, doors and paint', 'ground_floor', 13, 0.72, 0.97),
      (8, 'শেষ পরীক্ষা ও হস্তান্তর', 'Final checks and handover', 'ground_floor', 3, 0.96, 1.00)
    ) as x(n, bn, en, gate, weight, a, b);
    return;
  end if;

  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if p_status = 'finished' and v.status <> 'finished' and exists (
    select 1 from public.build_stages s where s.project_id = p_project and coalesce((
      select d.progress from public.build_diary d where d.stage_id = s.id and d.progress is not null and d.cancelled_at is null
      order by d.day desc, d.created_at desc, d.id desc limit 1), 0) < 100) then
    perform app.fail('build_not_finished');
  end if;
  update public.build_plans set starts_on = p_starts, ends_on = p_ends, status = p_status, budget = p_budget,
    planned = p_planned, revision = revision + 1 where project_id = p_project;
end $$;

create function public.save_build_stage(p_id uuid, p_project uuid, p_name_bn text, p_name_en text, p_gate text,
  p_weight numeric, p_starts date, p_ends date, p_sort integer) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_id uuid := p_id; v_old public.build_stages;
begin
  perform app.require_admin();
  perform app.lock_build(p_project);
  if length(trim(coalesce(p_name_bn, ''))) < 2 or length(trim(coalesce(p_name_en, ''))) < 2 then perform app.fail('name_required'); end if;
  if p_starts is null or p_ends is null or p_ends < p_starts then perform app.fail('invalid_date'); end if;
  if v_id is null then
    insert into public.build_stages (project_id, name_bn, name_en, needs_gate, weight, starts_on, ends_on, sort)
    values (p_project, trim(p_name_bn), trim(p_name_en), p_gate, p_weight, p_starts, p_ends, p_sort) returning id into v_id;
    return v_id;
  end if;
  select * into v_old from public.build_stages where id = v_id and project_id = p_project;
  if v_old.id is null then perform app.fail('not_found'); end if;
  -- Otherwise the step could be skipped by changing it after work has started.
  if v_old.needs_gate <> p_gate and (exists (select 1 from public.build_usage where stage_id = v_id)
     or exists (select 1 from public.build_diary where stage_id = v_id) or exists (select 1 from public.build_costs where stage_id = v_id)) then
    perform app.fail('stage_in_use');
  end if;
  -- A new weight would change the progress in the reports of closed months.
  if v_old.weight <> p_weight and exists (select 1 from public.build_plans where project_id = p_project and closed_through is not null) then
    perform app.fail('month_closed');
  end if;
  update public.build_stages set name_bn = trim(p_name_bn), name_en = trim(p_name_en), needs_gate = p_gate, weight = p_weight,
    starts_on = p_starts, ends_on = p_ends, sort = p_sort where id = v_id;
  return v_id;
end $$;

-- A stage added after a month is closed would also change that month's progress.
create function app.check_new_stage() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if exists (select 1 from public.build_plans where project_id = new.project_id and closed_through is not null) then
    perform app.fail('month_closed');
  end if;
  return new;
end $$;
create trigger check_new_stage before insert on public.build_stages for each row execute function app.check_new_stage();

create function public.set_build_team(p_project uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  perform app.lock_build(p_project);
  if exists (select 1 from unnest(coalesce(p_users, '{}')) u
             where not exists (select 1 from public.profiles where id = u and role = 'staff' and active)) then
    perform app.fail('not_found');
  end if;
  delete from public.build_team where project_id = p_project and user_id <> all (coalesce(p_users, '{}'));
  insert into public.build_team (project_id, user_id) select p_project, u from unnest(coalesce(p_users, '{}')) u on conflict do nothing;
end $$;

-- Records that a step was signed. The steps must be signed in order.
create function public.sign_build_gate(p_project uuid, p_gate text, p_day date, p_signed_by text, p_license text, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_admin();
  v_plan public.build_plans := app.lock_build(p_project);
  v_at integer := array_position(app.build_gates(), p_gate);
begin
  if v_at is null then perform app.fail('invalid_value'); end if;
  if p_day is null or p_day < date '2000-01-01' or p_day > (now() at time zone 'Asia/Dhaka')::date then perform app.fail('invalid_date'); end if;
  if length(trim(coalesce(p_signed_by, ''))) < 2 or length(trim(coalesce(p_license, ''))) < 2 then perform app.fail('gate_sign_missing'); end if;
  if exists (select 1 from public.build_gate_signs where project_id = p_project and gate = p_gate) then perform app.fail('append_only'); end if;
  if v_at > 1 and not exists (select 1 from public.build_gate_signs
                              where project_id = p_project and gate = (app.build_gates())[v_at - 1] and signed_on <= p_day) then
    perform app.fail('gate_order');
  end if;
  insert into public.build_gate_signs (project_id, gate, signed_on, signed_by, license_no, note, recorded_by)
  values (p_project, p_gate, p_day, trim(p_signed_by), trim(p_license), trim(coalesce(p_note, '')), v_me);
end $$;

-- Suppliers are shared by every project, so anyone who works on a project can add one. Only admins can change one.
create function public.save_supplier(p_id uuid, p_name text, p_name_en text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v_id uuid := p_id;
begin
  if not app.can_use_suppliers() then perform app.fail('access_denied'); end if;
  if length(trim(coalesce(p_name, ''))) < 2 then perform app.fail('name_required'); end if;
  if v_id is null then
    if exists (select 1 from public.suppliers where lower(trim(name)) = lower(trim(p_name))) then perform app.fail('already_exists'); end if;
    insert into public.suppliers (name, name_en, created_by) values (trim(p_name), trim(coalesce(p_name_en, '')), v_me) returning id into v_id;
  else
    perform app.require_admin();
    update public.suppliers set name = trim(p_name), name_en = trim(coalesce(p_name_en, '')) where id = v_id;
    if not found then perform app.fail('not_found'); end if;
  end if;
  return v_id;
end $$;

create function app.can_use_suppliers() returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select app.is_admin() or exists (select 1 from public.build_team t where t.user_id = auth.uid() and app.in_build_team(t.project_id))
$$;

-- Entry functions -------------------------------------------------------------------------------------------
-- The request key makes a repeated save, such as a double press, return the first entry.

create function public.add_supplier_payment(p_project uuid, p_supplier uuid, p_day date, p_amount numeric,
  p_paid_by text, p_reference text, p_note text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_plan public.build_plans := app.lock_build(p_project); v_id uuid;
begin
  select id into v_id from public.supplier_payments where request_key = p_request_key and project_id = p_project;
  if v_id is not null then return v_id; end if;
  perform app.check_build_day(v_plan, p_day);
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 1e12 then perform app.fail('invalid_amount'); end if;
  if not exists (select 1 from public.suppliers where id = p_supplier and active) then perform app.fail('supplier_required'); end if;
  insert into public.supplier_payments (project_id, supplier_id, day, amount, paid_by, reference, note, request_key, created_by)
  values (p_project, p_supplier, p_day, p_amount, p_paid_by, trim(coalesce(p_reference, '')), trim(coalesce(p_note, '')), p_request_key, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.add_build_cost(p_project uuid, p_day date, p_item text, p_quantity numeric, p_unit_price numeric,
  p_stage uuid, p_supplier uuid, p_invoice text, p_note text, p_paid_now numeric, p_paid_by text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_plan public.build_plans := app.lock_build(p_project);
  v_id uuid;
  v_category text;
begin
  select id into v_id from public.build_costs where request_key = p_request_key and project_id = p_project;
  if v_id is not null then return v_id; end if;
  perform app.check_build_day(v_plan, p_day);
  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity, 3) or p_quantity > 1e9 then perform app.fail('invalid_quantity'); end if;
  if p_unit_price is null or p_unit_price < 0 or p_unit_price <> round(p_unit_price, 2) or p_unit_price > 1e10 then perform app.fail('invalid_amount'); end if;
  select category into v_category from public.build_items where key = p_item and active;
  if v_category is null then perform app.fail('item_required'); end if;
  if v_category in ('labour','equipment') then
    perform app.check_build_work(v_plan, p_stage, p_day);
  elsif p_stage is not null and not exists (select 1 from public.build_stages where id = p_stage and project_id = p_project) then
    perform app.fail('stage_required');
  end if;
  if p_supplier is not null and not exists (select 1 from public.suppliers where id = p_supplier and active) then
    perform app.fail('supplier_required');
  end if;
  if coalesce(p_paid_now, 0) > 0 and p_supplier is null then perform app.fail('supplier_required'); end if;
  insert into public.build_costs (project_id, day, item_key, stage_id, supplier_id, quantity, unit_price, invoice_no, note, request_key, created_by)
  values (p_project, p_day, p_item, p_stage, p_supplier, p_quantity, p_unit_price, trim(coalesce(p_invoice, '')),
          trim(coalesce(p_note, '')), p_request_key, auth.uid())
  returning id into v_id;
  -- Uses the same key for the payment, so neither part can be saved twice.
  if coalesce(p_paid_now, 0) <> 0 then
    perform public.add_supplier_payment(p_project, p_supplier, p_day, p_paid_now, p_paid_by, '', trim(coalesce(p_invoice, '')), p_request_key);
  end if;
  return v_id;
end $$;

create function public.add_build_usage(p_project uuid, p_day date, p_item text, p_quantity numeric, p_stage uuid,
  p_note text, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_plan public.build_plans := app.lock_build(p_project); v_id uuid;
begin
  select id into v_id from public.build_usage where request_key = p_request_key and project_id = p_project;
  if v_id is not null then return v_id; end if;
  perform app.check_build_day(v_plan, p_day);
  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity, 3) or p_quantity > 1e9 then perform app.fail('invalid_quantity'); end if;
  if not exists (select 1 from public.build_items where key = p_item and category = 'material') then perform app.fail('item_required'); end if;
  perform app.check_build_work(v_plan, p_stage, p_day);
  insert into public.build_usage (project_id, day, item_key, stage_id, quantity, note, request_key, created_by)
  values (p_project, p_day, p_item, p_stage, p_quantity, trim(coalesce(p_note, '')), p_request_key, auth.uid())
  returning id into v_id;
  perform app.check_stock(p_project, p_item);
  return v_id;
end $$;

create function public.add_build_diary(p_project uuid, p_day date, p_stage uuid, p_body text, p_body_en text,
  p_workers integer, p_progress numeric, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_plan public.build_plans := app.lock_build(p_project); v_id uuid;
begin
  select id into v_id from public.build_diary where request_key = p_request_key and project_id = p_project;
  if v_id is not null then return v_id; end if;
  perform app.check_build_day(v_plan, p_day);
  if length(trim(coalesce(p_body, ''))) < 3 then perform app.fail('diary_required'); end if;
  -- An entry without a stage, such as a meeting, can be added before building starts.
  if p_stage is not null or p_progress is not null then perform app.check_build_work(v_plan, p_stage, p_day); end if;
  insert into public.build_diary (project_id, day, stage_id, body, body_en, workers, progress, request_key, created_by)
  values (p_project, p_day, p_stage, trim(p_body), trim(coalesce(p_body_en, '')), p_workers, p_progress, p_request_key, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Corrects a mistake. If the entry's month is open, the opposite entry gets the same date. Otherwise
-- it gets today's date, so closed months stay the same.
create function public.reverse_build_entry(p_kind text, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_me uuid := app.require_admin();
  v_project uuid;
  v_plan public.build_plans;
  v_day date;
  v_item text;
begin
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then perform app.fail('reason_required'); end if;
  if p_kind = 'cost' then select project_id, day, item_key into v_project, v_day, v_item from public.build_costs where id = p_id and reverses is null;
  elsif p_kind = 'usage' then select project_id, day, item_key into v_project, v_day, v_item from public.build_usage where id = p_id and reverses is null;
  elsif p_kind = 'payment' then select project_id, day into v_project, v_day from public.supplier_payments where id = p_id and reverses is null;
  elsif p_kind = 'diary' then select project_id, day into v_project, v_day from public.build_diary where id = p_id and cancelled_at is null;
  end if;
  if v_project is null then perform app.fail('not_found'); end if;
  v_plan := app.lock_build(v_project);

  if p_kind = 'diary' then
    if v_day <= v_plan.closed_through then perform app.fail('month_closed'); end if;
    update public.build_diary set cancelled_at = now(), cancelled_by = v_me, cancel_note = trim(p_reason)
    where id = p_id and cancelled_at is null;
    if not found then perform app.fail('append_only'); end if;
    return;
  end if;
  if v_day <= v_plan.closed_through then v_day := (now() at time zone 'Asia/Dhaka')::date; end if;
  perform app.check_build_day(v_plan, v_day);
  begin
    if p_kind = 'cost' then
      insert into public.build_costs (project_id, day, item_key, stage_id, supplier_id, quantity, unit_price, invoice_no, note, reverses, request_key, created_by)
      select project_id, v_day, item_key, stage_id, supplier_id, -quantity, unit_price, invoice_no, trim(p_reason), id, gen_random_uuid(), v_me
      from public.build_costs where id = p_id;
    elsif p_kind = 'usage' then
      insert into public.build_usage (project_id, day, item_key, stage_id, quantity, note, reverses, request_key, created_by)
      select project_id, v_day, item_key, stage_id, -quantity, trim(p_reason), id, gen_random_uuid(), v_me
      from public.build_usage where id = p_id;
    else
      insert into public.supplier_payments (project_id, supplier_id, day, amount, paid_by, reference, note, reverses, request_key, created_by)
      select project_id, supplier_id, v_day, -amount, paid_by, reference, trim(p_reason), id, gen_random_uuid(), v_me
      from public.supplier_payments where id = p_id;
    end if;
  exception when unique_violation then perform app.fail('append_only');
  end;
  -- Material that has already been used cannot be taken back out of the purchases.
  if v_item is not null and exists (select 1 from public.build_items where key = v_item and category = 'material') then
    perform app.check_stock(v_project, v_item);
  end if;
end $$;

-- Closes this month and every earlier one. Only a month that has ended can be closed, and it cannot be reopened.
create function public.close_build_month(p_project uuid, p_month date) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v_plan public.build_plans;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  perform app.require_admin();
  v_plan := app.lock_build(p_project);
  if v_end is null or v_end >= (now() at time zone 'Asia/Dhaka')::date then perform app.fail('month_not_over'); end if;
  if v_end <= v_plan.closed_through then perform app.fail('month_closed'); end if;
  update public.build_plans set closed_through = v_end where project_id = p_project;
end $$;

-- Reports -----------------------------------------------------------------------------------------------------

-- How much of each stage was done on a date. Uses the latest entry that was not cancelled.
create function app.stage_progress(p_stage uuid, p_day date) returns numeric
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce((select progress from public.build_diary
    where stage_id = p_stage and progress is not null and cancelled_at is null and day <= p_day
    order by day desc, created_at desc, id desc limit 1), 0)
$$;

-- Everything for one period, worked out in the database: one month, one year, or the whole project.
-- "opening" is before the period, and "_all" is everything up to its last day.
create function public.build_report(p_project uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_plan public.build_plans; v_before date := p_from - 1;
begin
  perform app.require_user();
  if not app.can_edit_build(p_project) then perform app.fail('access_denied'); end if;
  select * into v_plan from public.build_plans where project_id = p_project;
  if v_plan.project_id is null then perform app.fail('build_not_started'); end if;
  if p_from is null or p_to is null or p_to < p_from then perform app.fail('invalid_date'); end if;
  return (
    with costs as materialized (
      select c.*, i.category from public.build_costs c join public.build_items i on i.key = c.item_key
      where c.project_id = p_project and c.day <= p_to
    ), used as materialized (
      select * from public.build_usage where project_id = p_project and day <= p_to
    ), pays as materialized (
      select * from public.supplier_payments where project_id = p_project and day <= p_to
    ), stages as materialized (
      select s.*, app.stage_progress(s.id, v_before) as before, app.stage_progress(s.id, p_to) as now
      from public.build_stages s where s.project_id = p_project
    ), items as (
      select i.*, coalesce(c.opening, 0) - coalesce(u.opening, 0) as opening, coalesce(c.bought, 0) as bought,
             coalesce(c.cost, 0) as cost, coalesce(c.bought_all, 0) as bought_all, coalesce(c.cost_all, 0) as cost_all,
             coalesce(u.used, 0) as used, coalesce(u.used_all, 0) as used_all
      from public.build_items i
      left join (select item_key, sum(quantity) filter (where day < p_from) as opening,
                        sum(quantity) filter (where day >= p_from) as bought, sum(amount) filter (where day >= p_from) as cost,
                        sum(quantity) as bought_all, sum(amount) as cost_all from costs group by item_key) c on c.item_key = i.key
      left join (select item_key, sum(quantity) filter (where day < p_from) as opening,
                        sum(quantity) filter (where day >= p_from) as used, sum(quantity) as used_all
                 from used group by item_key) u on u.item_key = i.key
      where c.item_key is not null or u.item_key is not null or v_plan.planned ? i.key
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'totals', jsonb_build_object(
        'spent', coalesce((select sum(amount) from costs where day >= p_from), 0),
        'spent_all', coalesce((select sum(amount) from costs), 0),
        -- A cost without a supplier was paid on the same day.
        'paid', coalesce((select sum(amount) from costs where day >= p_from and supplier_id is null), 0)
              + coalesce((select sum(amount) from pays where day >= p_from), 0),
        'paid_all', coalesce((select sum(amount) from costs where supplier_id is null), 0) + coalesce((select sum(amount) from pays), 0),
        'person_days', coalesce((select sum(quantity) from costs where day >= p_from and category = 'labour'), 0),
        'progress_before', coalesce((select round(sum(weight * before) / sum(weight), 2) from stages), 0),
        'progress', coalesce((select round(sum(weight * now) / sum(weight), 2) from stages), 0)),
      'categories', (
        select jsonb_agg(jsonb_build_object('category', k.c, 'budget', coalesce((v_plan.budget ->> k.c)::numeric, 0),
                 'spent', coalesce((select sum(amount) from costs where category = k.c and day >= p_from), 0),
                 'spent_all', coalesce((select sum(amount) from costs where category = k.c), 0)) order by k.n)
        from unnest(array['material','labour','equipment','service','fee','other']) with ordinality k(c, n)),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('key', key, 'category', category, 'label_bn', label_bn, 'label_en', label_en,
                 'unit_bn', unit_bn, 'unit_en', unit_en, 'planned', (v_plan.planned ->> key)::numeric,
                 'opening', opening, 'bought', bought, 'used', used, 'closing', opening + bought - used, 'cost', cost,
                 'bought_all', bought_all, 'used_all', used_all, 'cost_all', cost_all) order by sort, key) from items), '[]'),
      'stages', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'name_bn', s.name_bn, 'name_en', s.name_en, 'weight', s.weight,
                 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'before', s.before, 'now', s.now,
                 'spent', coalesce((select sum(amount) from costs c where c.stage_id = s.id and c.day >= p_from), 0),
                 'spent_all', coalesce((select sum(amount) from costs c where c.stage_id = s.id), 0)) order by s.sort, s.name_en) from stages s), '[]'),
      'suppliers', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'name_en', s.name_en,
                 'opening', x.opening, 'bills', x.bills, 'paid', x.paid, 'balance', x.opening + x.bills - x.paid) order by s.name)
        from (select supplier_id, coalesce(sum(a) filter (where day < p_from), 0) as opening,
                     coalesce(sum(a) filter (where day >= p_from and bill), 0) as bills,
                     coalesce(-sum(a) filter (where day >= p_from and not bill), 0) as paid
              from (select supplier_id, day, amount as a, true as bill from costs where supplier_id is not null
                    union all select supplier_id, day, -amount, false from pays) y
              group by supplier_id) x join public.suppliers s on s.id = x.supplier_id), '[]'),
      'months', coalesce((
        select jsonb_agg(jsonb_build_object('month', m, 'spent', spent, 'paid', paid) order by m)
        from (select date_trunc('month', day)::date as m, sum(spent) as spent, sum(paid) as paid
              from (select day, amount as spent, case when supplier_id is null then amount else 0 end as paid from costs where day >= p_from
                    union all select day, 0, amount from pays where day >= p_from) z
              group by 1) q), '[]'),
      'diary', coalesce((
        select jsonb_agg(to_jsonb(d) - 'request_key' order by d.day, d.created_at)
        from public.build_diary d where d.project_id = p_project and d.day between p_from and p_to and d.cancelled_at is null), '[]')));
end $$;

-- Every entry in a period, for the lists and CSV files. There is no row limit, so nothing is left out.
create function public.build_entries(p_project uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_user();
  if not app.can_edit_build(p_project) then perform app.fail('access_denied'); end if;
  return jsonb_build_object(
    'costs', coalesce((select jsonb_agg(to_jsonb(c) - 'request_key' || jsonb_build_object(
        'reversed', exists (select 1 from public.build_costs r where r.reverses = c.id)) order by c.day desc, c.created_at desc)
      from public.build_costs c where c.project_id = p_project and c.day between p_from and p_to), '[]'),
    'usage', coalesce((select jsonb_agg(to_jsonb(u) - 'request_key' || jsonb_build_object(
        'reversed', exists (select 1 from public.build_usage r where r.reverses = u.id)) order by u.day desc, u.created_at desc)
      from public.build_usage u where u.project_id = p_project and u.day between p_from and p_to), '[]'),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) - 'request_key' || jsonb_build_object(
        'reversed', exists (select 1 from public.supplier_payments r where r.reverses = p.id)) order by p.day desc, p.created_at desc)
      from public.supplier_payments p where p.project_id = p_project and p.day between p_from and p_to), '[]'));
end $$;

-- Progress only, for everyone who can see the project. It never includes money, suppliers or diary entries.
create function public.project_progress() returns jsonb
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('project_id', b.project_id, 'status', b.status, 'starts_on', b.starts_on, 'ends_on', b.ends_on,
    'progress', coalesce((select round(sum(s.weight * app.stage_progress(s.id, current_date + 1)) / sum(s.weight), 2)
                          from public.build_stages s where s.project_id = b.project_id), 0),
    'stages', coalesce((select jsonb_agg(jsonb_build_object('name_bn', s.name_bn, 'name_en', s.name_en,
                          'progress', app.stage_progress(s.id, current_date + 1)) order by s.sort, s.name_en)
                        from public.build_stages s where s.project_id = b.project_id), '[]')) order by b.created_at), '[]')
  from public.build_plans b where app.role() is not null and app.can_see_project(b.project_id)
$$;

-- Photos and receipts --------------------------------------------------------------------------------------------

alter table public.files drop constraint files_kind_check;
alter table public.files add constraint files_kind_check check (kind in
  ('application_doc','site_photo','nid','receipt','project_photo','soil_report','offer_photo','offer_legal','build_photo','build_receipt'));

-- The project a photo or receipt belongs to.
create function app.build_file_project(p_kind text, p_ref uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case p_kind when 'build_photo' then (select project_id from public.build_diary where id = p_ref)
                     when 'build_receipt' then (select project_id from public.build_costs where id = p_ref) end
$$;

alter function app.can_add_file(text, uuid) rename to can_add_earlier_file;
create function app.can_add_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind in ('build_photo','build_receipt')
    then coalesce(app.can_edit_build(app.build_file_project(p_kind, p_ref)), false) and app.build_file_project(p_kind, p_ref) is not null
         and (select count(*) from public.files f where f.kind = p_kind and f.ref_id = p_ref) < 10
    else app.can_add_earlier_file(p_kind, p_ref) end
$$;
alter function app.can_read_file(text, uuid) rename to can_read_earlier_file;
create function app.can_read_file(p_kind text, p_ref uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select case when p_kind in ('build_photo','build_receipt')
    then app.build_file_project(p_kind, p_ref) is not null and app.can_edit_build(app.build_file_project(p_kind, p_ref))
    else app.can_read_earlier_file(p_kind, p_ref) end
$$;
-- A policy stays linked to the function it was created with, even after a rename.
drop policy read on public.files;
create policy read on public.files for select to authenticated using (app.can_read_file(kind, ref_id));

create function app.check_build_photo() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if new.kind = 'build_photo' and new.mime not like 'image/%' then perform app.fail('image_required'); end if;
  return new;
end $$;
create trigger check_build_photo before insert on public.files for each row execute function app.check_build_photo();

-- Access ------------------------------------------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['build_items','build_plans','build_team','build_gate_signs','build_stages','suppliers',
                           'build_costs','build_usage','supplier_payments','build_diary'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit()', t);
    if t not in ('build_items','suppliers') then
      execute format('create policy read on public.%I for select to authenticated using (app.can_edit_build(project_id))', t);
    end if;
  end loop;
  foreach t in array array['build_items','build_plans','build_stages','suppliers'] loop
    execute format('create trigger touch before update on public.%I for each row execute function app.touch()', t);
  end loop;
end $$;
create policy read on public.suppliers for select to authenticated using (app.can_use_suppliers());
create policy read on public.build_items for select to authenticated using (app.role() is not null);
grant insert, update on public.build_items to authenticated;
create policy admin_insert on public.build_items for insert to authenticated with check (app.is_admin());
create policy admin_update on public.build_items for update to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on sequence app.build_cost_seq from public, anon, authenticated;

revoke all on function
  app.build_gates(), app.protect_diary(), app.protect_build_item(), app.in_build_team(uuid), app.can_edit_build(uuid),
  app.lock_build(uuid), app.check_build_day(public.build_plans, date), app.check_build_work(public.build_plans, uuid, date),
  app.check_stock(uuid, text), app.check_new_stage(), app.can_use_suppliers(), app.stage_progress(uuid, date),
  app.build_file_project(text, uuid), app.can_add_file(text, uuid), app.can_read_file(text, uuid), app.check_build_photo(),
  public.save_build_plan(uuid, integer, date, date, text, jsonb, jsonb),
  public.save_build_stage(uuid, uuid, text, text, text, numeric, date, date, integer),
  public.set_build_team(uuid, uuid[]), public.sign_build_gate(uuid, text, date, text, text, text),
  public.save_supplier(uuid, text, text),
  public.add_supplier_payment(uuid, uuid, date, numeric, text, text, text, uuid),
  public.add_build_cost(uuid, date, text, numeric, numeric, uuid, uuid, text, text, numeric, text, uuid),
  public.add_build_usage(uuid, date, text, numeric, uuid, text, uuid),
  public.add_build_diary(uuid, date, uuid, text, text, integer, numeric, uuid),
  public.reverse_build_entry(text, uuid, text), public.close_build_month(uuid, date),
  public.build_report(uuid, date, date), public.build_entries(uuid, date, date), public.project_progress()
from public, anon, authenticated, service_role;
grant execute on function
  app.can_edit_build(uuid), app.can_use_suppliers(), app.can_read_file(text, uuid),
  public.save_build_plan(uuid, integer, date, date, text, jsonb, jsonb),
  public.save_build_stage(uuid, uuid, text, text, text, numeric, date, date, integer),
  public.set_build_team(uuid, uuid[]), public.sign_build_gate(uuid, text, date, text, text, text),
  public.save_supplier(uuid, text, text),
  public.add_supplier_payment(uuid, uuid, date, numeric, text, text, text, uuid),
  public.add_build_cost(uuid, date, text, numeric, numeric, uuid, uuid, text, text, numeric, text, uuid),
  public.add_build_usage(uuid, date, text, numeric, uuid, text, uuid),
  public.add_build_diary(uuid, date, uuid, text, text, integer, numeric, uuid),
  public.reverse_build_entry(text, uuid, text), public.close_build_month(uuid, date),
  public.build_report(uuid, date, date), public.build_entries(uuid, date, date), public.project_progress()
to authenticated;
