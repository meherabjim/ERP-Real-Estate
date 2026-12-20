-- Rate versions (the owner's order of 20 Dec 2026). The built-in defaults stay the automatic rates. When the admin
-- changes a rate, by any way the app offers (the rates dialog, the settings table, "save as the market price" on an
-- estimate, the labour percentage), the change is kept as a new version (value, price date, source, who, when)
-- instead of only overwriting: the rates table and the rate defaults always hold the latest version, which new
-- estimates use. Saved estimates already keep the rates they were made with (the rates are part of their inputs,
-- migration 000600), and are re-priced only on purpose ("Use current rates" on the estimate page).
-- Versions can never be changed or deleted.

create table public.rate_versions (
  id bigint generated always as identity primary key,
  -- 'rate': a row of public.rates (material prices, labour); 'input': a rate kept as an estimate default
  -- (public.estimator_inputs, a key starting with "rate" that has no row in rates, such as rateLift).
  kind text not null check (kind in ('rate', 'input')),
  key text not null,
  value numeric(14, 3) not null check (value >= 0),
  price_date date,
  source_bn text not null default '',
  source_en text not null default '',
  set_by uuid,
  set_by_name text not null,
  set_at timestamptz not null default now()
);
create index on public.rate_versions (kind, key, set_at desc, id desc);

alter table public.rate_versions enable row level security;
create policy read on public.rate_versions for select to authenticated using (app.role() is not null);
grant select on public.rate_versions to authenticated;
create trigger rate_versions_append_only before update or delete or truncate on public.rate_versions
  for each statement execute function app.block_change();
create trigger audit after insert or update or delete on public.rate_versions for each row execute function app.audit();

create function app.who_name() returns text
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select coalesce((select full_name from public.profiles where id = auth.uid()), 'system')
$$;

-- A new version whenever a material rate's value or price date changes.
create function app.keep_rate_version() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.value is not distinct from old.value and new.price_date is not distinct from old.price_date then
    return null;
  end if;
  insert into public.rate_versions (kind, key, value, price_date, source_bn, source_en, set_by, set_by_name)
  values ('rate', new.key, new.value, new.price_date, coalesce(new.source_bn, ''), coalesce(new.source_en, ''), auth.uid(), app.who_name());
  return null;
end $$;
create trigger keep_version after insert or update on public.rates for each row execute function app.keep_rate_version();

-- A new version whenever a rate kept as an estimate default changes (numbers only; an empty rate is no version).
create function app.keep_input_rate_version() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if new.key not like 'rate%' or new.rate_key is not null or new.crew_key is not null
     or jsonb_typeof(new.default_value) is distinct from 'number' then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.default_value is not distinct from old.default_value then return null; end if;
  insert into public.rate_versions (kind, key, value, price_date, source_bn, source_en, set_by, set_by_name)
  values ('input', new.key, (new.default_value #>> '{}')::numeric, (now() at time zone 'Asia/Dhaka')::date,
          'অ্যাডমিনের দেওয়া দর', 'Rate entered by the admin', auth.uid(), app.who_name());
  return null;
end $$;
create trigger keep_version after insert or update on public.estimator_inputs for each row execute function app.keep_input_rate_version();

-- The first version of every rate: the value it has now (the built-in default, or the admin's price so far).
insert into public.rate_versions (kind, key, value, price_date, source_bn, source_en, set_by, set_by_name)
select 'rate', key, value, price_date, coalesce(source_bn, ''), coalesce(source_en, ''), null, 'system'
from public.rates;
insert into public.rate_versions (kind, key, value, price_date, source_bn, source_en, set_by, set_by_name)
select 'input', key, (default_value #>> '{}')::numeric, null, 'শুরুর দর (অ্যাপের নিজের)', 'Starting rate (built in)', null, 'system'
from public.estimator_inputs
where key like 'rate%' and rate_key is null and crew_key is null and jsonb_typeof(default_value) = 'number';

-- The versions of one estimate rate (its estimate input key, such as rateCement or rateLift), newest first.
create function public.rate_history(p_key text)
returns table (value numeric, price_date date, source_bn text, source_en text, set_by_name text, set_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select v.value, v.price_date, v.source_bn, v.source_en, v.set_by_name, v.set_at
  from public.estimator_inputs i
  join public.rate_versions v
    on (i.rate_key is not null and v.kind = 'rate' and v.key = i.rate_key)
    or (i.rate_key is null and v.kind = 'input' and v.key = i.key)
  where i.key = p_key and app.role() is not null
  order by v.set_at desc, v.id desc
$$;
revoke all on function public.rate_history(text) from public, anon, authenticated, service_role;
grant execute on function public.rate_history(text) to authenticated;
