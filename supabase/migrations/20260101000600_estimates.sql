-- The building estimator, plus separate Bangla and English text for sources and units.

-- Sources and units in both languages --------------------------------------------------

alter table public.rates
  add column source_bn text not null default '', add column source_en text not null default '',
  add column unit_bn text not null default '', add column unit_en text not null default '';
alter table public.crew_templates
  add column source_bn text not null default '', add column source_en text not null default '',
  add column unit_bn text not null default '', add column unit_en text not null default '';
alter table public.payment_items
  add column source_bn text not null default '', add column source_en text not null default '';

-- Text an admin has already changed is copied to both languages. Only the original
-- English defaults are replaced with a Bangla version.
update public.rates set source_en = source, unit_en = unit,
  source_bn = case source
    when 'Not verified; recent reports about ৳490-550' then 'যাচাই হয়নি; সাম্প্রতিক খবরে প্রায় ৳490–550'
    when 'Not verified; update locally' then 'যাচাই হয়নি; স্থানীয় বাজারদর দিয়ে বদলান'
    when 'Not verified; recent mill-gate about ৳80,000-95,000 per tonne, retail is higher'
      then 'যাচাই হয়নি; মিলগেটে সাম্প্রতিক দর প্রতি টনে প্রায় ৳80,000–95,000, খুচরা দর বেশি'
    when 'Not verified; get a contractor quote' then 'যাচাই হয়নি; ঠিকাদারের কোটেশন নিন'
    else source end,
  unit_bn = case unit when '৳/bag' then '৳/ব্যাগ' when '৳/m³' then '৳/ঘনমিটার' when '৳/kg' then '৳/কেজি'
    when '৳/pc' then '৳/টি' when '৳/m²' then '৳/বর্গমিটার' else unit end;
update public.crew_templates set source_en = source, unit_en = unit,
  source_bn = case source when 'Assumed until confirmed by contractor'
    then 'অনুমান; ঠিকাদারের সাথে নিশ্চিত করুন' else source end,
  unit_bn = case unit when 'piles/day' then 'টি পাইল/দিন' when 'm³/day' then 'ঘনমিটার/দিন'
    when 'm²/day' then 'বর্গমিটার/দিন' else unit end;
update public.payment_items set source_en = source,
  source_bn = case source when 'Not set by the company yet'
    then 'কোম্পানি এখনো ঠিক করেনি' else source end;

alter table public.rates drop column source, drop column unit;
alter table public.crew_templates drop column source, drop column unit;
alter table public.payment_items drop column source;

-- The app now shows these settings as switches, so the labels no longer mention values to type.
update public.app_settings set label_bn = 'আবেদন জমার আগে জমির মালিককে ফোন যাচাই করতে হবে',
  label_en = 'Landowners must verify their phone before submitting' where key = 'self_submit_needs_phone';
update public.app_settings set label_bn = 'বিনিয়োগকারীর অনলাইন পেমেন্ট',
  label_en = 'Online payments by investors' where key = 'investor_online_payments';

-- A wrong value here could silently switch off a rule, so each setting is checked.
create function app.check_setting() returns trigger
language plpgsql set search_path = pg_catalog, app, pg_temp as $$
begin
  if new.key = 'external_channels' then
    if jsonb_typeof(new.value) <> 'object' then perform app.fail('invalid_value'); end if;
    if exists (select 1 from jsonb_each(new.value) e
               where jsonb_typeof(e.value) <> 'array' or not e.value <@ '["sms","email"]'::jsonb) then
      perform app.fail('invalid_value');
    end if;
  elsif new.key in ('self_submit_needs_phone','investor_online_payments') and jsonb_typeof(new.value) <> 'boolean' then
    perform app.fail('invalid_value');
  end if;
  return new;
end $$;
create trigger check_setting before insert or update on public.app_settings
  for each row execute function app.check_setting();

-- Estimator inputs --------------------------------------------------------------------------
-- Every input, its limits and its default value. An admin can change only the default.
-- Rates and crews take their default from the rates and crew_templates tables.

create table public.estimator_inputs (
  key text primary key,
  sort integer not null,
  kind text not null check (kind in ('number','integer','choice','yes_no','text','depths')),
  min_value numeric,
  max_value numeric,
  choices text[] not null default '{}',
  optional boolean not null default false,
  default_value jsonb not null,   -- JSON null means "not known yet"
  rate_key text references public.rates (key),
  crew_key text references public.crew_templates (key),
  crew_part text check (crew_part in ('people','output')),
  updated_at timestamptz not null default now(),
  check ((crew_key is null) = (crew_part is null)),
  check (rate_key is null or crew_key is null)
);

-- TRUE if the value is allowed for this input.
create function app.input_ok(p public.estimator_inputs, v jsonb) returns boolean
language plpgsql immutable set search_path = pg_catalog, app, pg_temp as $$
declare n numeric;
begin
  if v is null then return false; end if;
  if v = 'null'::jsonb or v = '""'::jsonb then return p.optional; end if;
  case p.kind
  when 'number', 'integer' then
    if jsonb_typeof(v) <> 'number' then return false; end if;
    n := (v #>> '{}')::numeric;
    return n between p.min_value and p.max_value and (p.kind = 'number' or n = trunc(n));
  when 'choice' then return jsonb_typeof(v) = 'string' and (v #>> '{}') = any (p.choices);
  when 'yes_no' then return jsonb_typeof(v) = 'boolean';
  when 'text' then return jsonb_typeof(v) = 'string' and length(v #>> '{}') <= p.max_value;
  when 'depths' then
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) not between 1 and 20 then return false; end if;
    return not exists (select 1 from jsonb_array_elements(v) e
      where case when jsonb_typeof(e) = 'number'
                 then (e #>> '{}')::numeric not between p.min_value and p.max_value else true end);
  end case;
end $$;

create function app.check_estimator_default() returns trigger
language plpgsql set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if new.rate_key is null and new.crew_key is null and not app.input_ok(new, new.default_value) then
    perform app.fail('estimate_invalid', new.key);
  end if;
  return new;
end $$;

insert into public.estimator_inputs
  (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key, crew_key, crew_part) values
  ('floors', 10, 'integer', 1, 20, '{}', false, '1', null, null, null),
  ('units', 20, 'integer', 1, 20, '{}', false, '2', null, null, null),
  ('unitArea', 30, 'number', 100, 10000, '{}', false, '1500', null, null, null),
  ('bedrooms', 40, 'integer', 0, 10, '{}', false, '3', null, null, null),
  ('washrooms', 50, 'integer', 0, 10, '{}', false, '3', null, null, null),
  ('kitchens', 60, 'integer', 0, 5, '{}', false, '1', null, null, null),
  ('balconies', 70, 'integer', 0, 10, '{}', false, '2', null, null, null),
  ('plotKatha', 80, 'number', 0.5, 100, '{}', true, 'null', null, null, null),
  ('boreholes', 90, 'integer', 1, 20, '{}', false, '2', null, null, null),
  ('boreDepths', 100, 'depths', 5, 60, '{}', false, '[20,20]', null, null, null),
  ('soilVariability', 110, 'choice', null, null, array['uniform','average','erratic'], true, '""', null, null, null),
  ('buildingSize', 120, 'choice', null, null, array['small','large'], false, '"small"', null, null, null),
  ('soilSummary', 130, 'text', 0, 500, '{}', true, '""', null, null, null),
  ('pileCount', 140, 'integer', 0, 500, '{}', false, '16', null, null, null),
  ('pileDia', 150, 'number', 0.25, 0.6, '{}', false, '0.4', null, null, null),
  ('pileLength', 160, 'number', 3, 40, '{}', false, '15', null, null, null),
  ('pileType', 170, 'choice', null, null, array['bored','precast'], false, '"bored"', null, null, null),
  ('slabThickness', 180, 'number', 0.1, 0.2, '{}', false, '0.125', null, null, null),
  ('beamLength', 190, 'number', 0, 5000, '{}', false, '200', null, null, null),
  ('beamWidth', 200, 'number', 0.15, 0.6, '{}', false, '0.23', null, null, null),
  ('beamDepth', 210, 'number', 0.2, 1, '{}', false, '0.45', null, null, null),
  ('columnCount', 220, 'integer', 0, 200, '{}', false, '24', null, null, null),
  ('columnWidth', 230, 'number', 0.2, 1, '{}', false, '0.3', null, null, null),
  ('columnDepth', 240, 'number', 0.2, 1, '{}', false, '0.3', null, null, null),
  ('columnHeight', 250, 'number', 2, 6, '{}', false, '3', null, null, null),
  ('capConcrete', 260, 'number', 0, 1000, '{}', false, '12', null, null, null),
  ('wallLength', 270, 'number', 0, 5000, '{}', false, '150', null, null, null),
  ('wallHeight', 280, 'number', 2, 6, '{}', false, '3', null, null, null),
  ('wallThickness', 290, 'number', 0.075, 0.4, '{}', false, '0.127', null, null, null),
  ('bricksPerM3', 300, 'number', 300, 700, '{}', false, '500', null, null, null),
  ('mortarRatio', 310, 'number', 0.1, 0.5, '{}', false, '0.3', null, null, null),
  ('plasterFaces', 320, 'integer', 0, 2, '{}', false, '2', null, null, null),
  ('autoWall', 330, 'yes_no', null, null, '{}', false, 'true', null, null, null),
  ('wallPerBedroom', 340, 'number', 0, 30, '{}', false, '8', null, null, null),
  ('wallPerWashroom', 350, 'number', 0, 30, '{}', false, '5', null, null, null),
  ('wallPerKitchen', 360, 'number', 0, 30, '{}', false, '5', null, null, null),
  ('wallPerBalcony', 370, 'number', 0, 30, '{}', false, '3', null, null, null),
  ('waste', 380, 'number', 0, 20, '{}', false, '5', null, null, null),
  ('steelPerM3', 390, 'number', 40, 250, '{}', false, '100', null, null, null),
  ('cementPerM3', 400, 'number', 4, 12, '{}', false, '6.5', null, null, null),
  ('sandPerM3', 410, 'number', 0.2, 1, '{}', false, '0.45', null, null, null),
  ('stonePerM3', 420, 'number', 0.4, 1.5, '{}', false, '0.9', null, null, null),
  ('mortarCement', 430, 'number', 2, 15, '{}', false, '7', null, null, null),
  ('mortarSand', 440, 'number', 0.5, 1.5, '{}', false, '0.9', null, null, null),
  ('plasterCement', 450, 'number', 0.05, 1, '{}', false, '0.25', null, null, null),
  ('plasterSand', 460, 'number', 0.005, 0.1, '{}', false, '0.024', null, null, null),
  ('rateCement', 470, 'number', 1, 10000, '{}', false, '500', 'cement', null, null),
  ('rateSand', 480, 'number', 1, 100000, '{}', false, '1800', 'sand', null, null),
  ('rateStone', 490, 'number', 1, 100000, '{}', false, '3200', 'stone', null, null),
  ('rateSteel', 500, 'number', 1, 1000, '{}', false, '95', 'steel', null, null),
  ('rateBricks', 510, 'number', 0.1, 1000, '{}', false, '12', 'bricks', null, null),
  ('rateTiles', 520, 'number', 1, 50000, '{}', false, '900', 'tiles', null, null),
  ('labourPct', 530, 'number', 0, 100, '{}', false, '15', 'labour', null, null),
  ('rateBoredPile', 540, 'number', 0, 100000, '{}', true, 'null', null, null, null),
  ('ratePrecastPile', 550, 'number', 0, 100000, '{}', true, 'null', null, null, null),
  ('crewPiling', 560, 'integer', 1, 100, '{}', false, '8', null, 'piling', 'people'),
  ('outPiling', 570, 'number', 0.1, 20, '{}', false, '1', null, 'piling', 'output'),
  ('crewConcrete', 580, 'integer', 1, 100, '{}', false, '12', null, 'concrete', 'people'),
  ('outConcrete', 590, 'number', 0.1, 200, '{}', false, '4', null, 'concrete', 'output'),
  ('crewBrick', 600, 'integer', 1, 100, '{}', false, '6', null, 'brick', 'people'),
  ('outBrick', 610, 'number', 0.1, 100, '{}', false, '2.5', null, 'brick', 'output'),
  ('crewPlaster', 620, 'integer', 1, 100, '{}', false, '6', null, 'plaster', 'people'),
  ('outPlaster', 630, 'number', 0.1, 1000, '{}', false, '30', null, 'plaster', 'output'),
  ('crewTile', 640, 'integer', 1, 100, '{}', false, '4', null, 'tile', 'people'),
  ('outTile', 650, 'number', 0.1, 500, '{}', false, '15', null, 'tile', 'output');

create trigger check_default before insert or update on public.estimator_inputs
  for each row execute function app.check_estimator_default();

-- Today's default for every input, with where it came from and when it last changed.
create function public.estimate_defaults()
returns table (key text, kind text, min_value numeric, max_value numeric, value jsonb, editable boolean,
               status text, source_bn text, source_en text, updated_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select i.key, i.kind, i.min_value, i.max_value,
         case when r.key is not null then to_jsonb(r.value)
              when i.crew_part = 'people' then to_jsonb(c.mistri + c.helpers)
              when i.crew_part = 'output' then to_jsonb(c.daily_output)
              else i.default_value end,
         r.key is null and c.key is null,
         coalesce(r.status, c.status, 'default'),
         coalesce(r.source_bn, c.source_bn, ''), coalesce(r.source_en, c.source_en, ''),
         coalesce(r.updated_at, c.updated_at, i.updated_at)
  from public.estimator_inputs i
  left join public.rates r on r.key = i.rate_key
  left join public.crew_templates c on c.key = i.crew_key
  where app.role() is not null
  order by i.sort
$$;

-- Changes one default. The value is inside an object, {"value": ...}, so that an empty value
-- (JSON null) is not mistaken for a missing one.
create function public.set_estimate_default(p_key text, p_change jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  perform app.require_admin();
  if p_change -> 'value' is null then perform app.fail('invalid_value'); end if;
  update public.estimator_inputs set default_value = p_change -> 'value'
  where key = p_key and rate_key is null and crew_key is null;
  if not found then perform app.fail('not_found'); end if;
end $$;

-- Saved estimates ---------------------------------------------------------------------------
-- Only the inputs are stored. Quantities and costs are worked out from them each time.
-- The rates are part of the inputs, so later price changes do not alter a saved estimate.

create sequence app.estimate_seq;

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default 'EST-' || lpad(nextval('app.estimate_seq')::text, 4, '0'),
  name text not null check (length(trim(name)) between 2 and 120),
  project_id uuid references public.projects (id),
  inputs jsonb not null,
  -- The value each person confirmed. If the input changes later, it no longer counts as confirmed.
  confirmed jsonb not null default '{}',
  revision integer not null default 1,
  archived boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.estimates (created_by);

-- Returns the key of the first input with a problem, or NULL.
create function app.estimate_problem(p_inputs jsonb) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_key text; i public.estimator_inputs;
begin
  if p_inputs is null or jsonb_typeof(p_inputs) <> 'object' then return 'inputs'; end if;
  select k into v_key from jsonb_object_keys(p_inputs) k
  where not exists (select 1 from public.estimator_inputs e where e.key = k) limit 1;
  if v_key is not null then return v_key; end if;
  for i in select * from public.estimator_inputs order by sort loop
    if not app.input_ok(i, p_inputs -> i.key) then return i.key; end if;
  end loop;
  -- Each borehole needs its own depth.
  if jsonb_array_length(p_inputs -> 'boreDepths') <> (p_inputs ->> 'boreholes')::integer then return 'boreDepths'; end if;
  return null;
end $$;

-- Saves a new estimate, or updates one. p_revision stops one person from overwriting
-- changes that someone else saved after they opened it.
create function public.save_estimate(p_id uuid, p_revision integer, p_name text, p_project uuid,
  p_inputs jsonb, p_confirmed jsonb) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); v public.estimates; v_key text; v_id uuid := p_id;
begin
  if not app.has_module('construction') then perform app.fail('access_denied'); end if;
  if length(trim(coalesce(p_name, ''))) not between 2 and 120 then perform app.fail('name_required'); end if;
  v_key := app.estimate_problem(p_inputs);
  if v_key is not null then perform app.fail('estimate_invalid', v_key); end if;
  if p_confirmed is null or jsonb_typeof(p_confirmed) <> 'object' then perform app.fail('invalid_value'); end if;
  if exists (select 1 from jsonb_object_keys(p_confirmed) k
             where not exists (select 1 from public.estimator_inputs e where e.key = k)) then
    perform app.fail('invalid_value');
  end if;

  if v_id is null then
    if p_project is not null and not app.can_see_project(p_project) then perform app.fail('not_found'); end if;
    insert into public.estimates (name, project_id, inputs, confirmed, created_by)
    values (trim(p_name), p_project, p_inputs, p_confirmed, v_me) returning id into v_id;
    return v_id;
  end if;

  select * into v from public.estimates where id = v_id for update;
  if v.id is null or v.archived or not (v.created_by = v_me or app.is_admin()) then perform app.fail('not_found'); end if;
  if v.revision is distinct from p_revision then perform app.fail('changed_elsewhere'); end if;
  if p_project is distinct from v.project_id and p_project is not null and not app.can_see_project(p_project) then
    perform app.fail('not_found');
  end if;
  update public.estimates set name = trim(p_name), project_id = p_project, inputs = p_inputs,
    confirmed = p_confirmed, revision = revision + 1 where id = v_id;
  return v_id;
end $$;

-- Hides an estimate from the list. The row and its history are kept.
create function public.archive_estimate(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user();
begin
  if not app.has_module('construction') then perform app.fail('access_denied'); end if;
  update public.estimates set archived = true
  where id = p_id and not archived and (created_by = v_me or app.is_admin());
  if not found then perform app.fail('not_found'); end if;
end $$;

-- Staff can now use the estimator. An admin can remove this under Users & permissions.
update public.role_defaults set modules = array_append(modules, 'construction')
where role = 'staff' and not 'construction' = any (modules);

-- Access ------------------------------------------------------------------------------------

alter table public.estimator_inputs enable row level security;
alter table public.estimates enable row level security;

create policy read on public.estimator_inputs for select to authenticated using (app.role() is not null);
create policy read on public.estimates for select to authenticated using (
  app.has_module('construction') and (created_by = auth.uid() or app.is_admin()));

revoke all on public.estimator_inputs, public.estimates from public, anon, authenticated;
grant select on public.estimator_inputs, public.estimates to authenticated;
revoke all on sequence app.estimate_seq from public, anon, authenticated;

revoke all on function
  app.check_setting(), app.input_ok(public.estimator_inputs, jsonb), app.check_estimator_default(),
  app.estimate_problem(jsonb), public.estimate_defaults(), public.set_estimate_default(text, jsonb),
  public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb), public.archive_estimate(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  app.has_module(text),
  public.estimate_defaults(), public.set_estimate_default(text, jsonb), public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb),
  public.archive_estimate(uuid)
to authenticated;

create trigger touch before update on public.estimator_inputs for each row execute function app.touch();
create trigger touch before update on public.estimates for each row execute function app.touch();
create trigger audit after insert or update or delete on public.estimator_inputs for each row execute function app.audit();
create trigger audit after insert or update or delete on public.estimates for each row execute function app.audit();
