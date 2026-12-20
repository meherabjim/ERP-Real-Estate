-- The building view (design round, phases 1 to 3, 2026-12-20). Additive only:
--   * three optional estimate fields with no value: the road's width and side (for the plot drawing and the front
--     setback) and a floor's wall length taken from a chosen plan or an architect's drawing (planWallLength). Empty, they
--     change no estimate: the wall length stays the one worked out from the building's size (space.ts sizedLengths);
--   * public.design_tables, the admin's tables for drawing the building: RAJUK setbacks by plot size and the smallest
--     rooms (Dhaka Imarat Nirman Bidhimala 2008, BNBC 2020). The starting values are marked "check with the architect".

update public.estimator_inputs set sort = sort + 2
  where sort > (select sort from public.estimator_inputs where key = 'plotWidth');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'plotWidth') s,
    (values ('roadWidth', 1, 'number', 5::numeric, 300::numeric, '{}'::text[], true, 'null'::jsonb),
            ('roadSide', 2, 'choice', null::numeric, null::numeric, array['front','back','left','right'], false, '"front"'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'wallLength');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select 'planWallLength', s.sort + 1, 'number', 0, 5000, '{}', true, 'null'::jsonb, null
  from (select sort from public.estimator_inputs where key = 'wallLength') s
on conflict (key) do nothing;

create table public.design_tables (
  key text primary key check (key in ('setbacks', 'roomMinimums')),
  rows jsonb not null check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) between 1 and 50),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);
alter table public.design_tables enable row level security;
create policy read on public.design_tables for select to authenticated using (app.role() is not null);
grant select on public.design_tables to authenticated;
create trigger audit after insert or update or delete on public.design_tables for each row execute function app.audit();

-- Setbacks in metres by plot size (up to maxKatha), from the road side (front), the back (rear) and each side.
insert into public.design_tables (key, rows) values ('setbacks', '[
  {"maxKatha": 2, "frontM": 1.5, "rearM": 1.0, "sideM": 0.8},
  {"maxKatha": 3, "frontM": 1.5, "rearM": 1.0, "sideM": 0.8},
  {"maxKatha": 4, "frontM": 1.5, "rearM": 1.5, "sideM": 1.0},
  {"maxKatha": 5, "frontM": 1.5, "rearM": 2.0, "sideM": 1.0},
  {"maxKatha": 7, "frontM": 1.5, "rearM": 2.0, "sideM": 1.25},
  {"maxKatha": 10, "frontM": 1.5, "rearM": 2.0, "sideM": 1.5},
  {"maxKatha": 20, "frontM": 3.0, "rearM": 3.0, "sideM": 1.5},
  {"maxKatha": 100000, "frontM": 3.0, "rearM": 3.0, "sideM": 3.0}
]'::jsonb),
-- The smallest rooms: area in m2 and the narrowest side in m.
('roomMinimums', '[
  {"kind": "bedroom", "areaM2": 9.5, "widthM": 2.6},
  {"kind": "living", "areaM2": 11.0, "widthM": 3.0},
  {"kind": "kitchen", "areaM2": 5.0, "widthM": 1.8},
  {"kind": "washroom", "areaM2": 2.8, "widthM": 1.2},
  {"kind": "balcony", "areaM2": 1.5, "widthM": 1.0},
  {"kind": "stair", "areaM2": 0, "widthM": 1.25},
  {"kind": "corridor", "areaM2": 0, "widthM": 1.0}
]'::jsonb);

create function public.set_design_table(p_key text, p_rows jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare r jsonb;
begin
  perform app.require_admin();
  if p_key not in ('setbacks', 'roomMinimums') or p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) not between 1 and 50 or length(p_rows::text) > 20000 then
    perform app.fail('invalid_value');
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) <> 'object' then perform app.fail('invalid_value'); end if;
    if p_key = 'setbacks' and not (
      jsonb_typeof(r -> 'maxKatha') = 'number' and (r ->> 'maxKatha')::numeric > 0
      and jsonb_typeof(r -> 'frontM') = 'number' and (r ->> 'frontM')::numeric between 0 and 30
      and jsonb_typeof(r -> 'rearM') = 'number' and (r ->> 'rearM')::numeric between 0 and 30
      and jsonb_typeof(r -> 'sideM') = 'number' and (r ->> 'sideM')::numeric between 0 and 30) then
      perform app.fail('invalid_value');
    end if;
    if p_key = 'roomMinimums' and not (
      jsonb_typeof(r -> 'kind') = 'string' and length(r ->> 'kind') between 2 and 30
      and jsonb_typeof(r -> 'areaM2') = 'number' and (r ->> 'areaM2')::numeric between 0 and 100
      and jsonb_typeof(r -> 'widthM') = 'number' and (r ->> 'widthM')::numeric between 0 and 20) then
      perform app.fail('invalid_value');
    end if;
  end loop;
  insert into public.design_tables (key, rows, updated_at, updated_by) values (p_key, p_rows, now(), auth.uid())
    on conflict (key) do update set rows = excluded.rows, updated_at = now(), updated_by = auth.uid();
end $$;

revoke all on function public.set_design_table(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_design_table(text, jsonb) to authenticated;
