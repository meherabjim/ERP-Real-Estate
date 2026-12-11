-- The admin's market prices, and switches for each part of the finishes.
-- 1. A price the admin types into an estimate and saves becomes the market price from that day: material prices go
--    into the price list with today's date, and the other prices become the starting value of new estimates.
-- 2. Paint, doors and windows, and tiles each have their own switch under "finishes". Saved estimates keep them on.

create function public.set_market_rate(p_key text, p_value numeric) returns void
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare
  v public.estimator_inputs;
begin
  perform app.require_admin();
  select * into v from public.estimator_inputs where key = p_key and key like 'rate%' and crew_key is null;
  if not found then perform app.fail('not_found'); end if;
  if p_value is null or p_value < 0 or (v.min_value is not null and p_value < v.min_value)
     or (v.max_value is not null and p_value > v.max_value) then perform app.fail('invalid_value'); end if;
  if v.rate_key is not null then
    if p_value <= 0 then perform app.fail('invalid_value'); end if;
    update public.rates set value = p_value, price_date = (now() at time zone 'Asia/Dhaka')::date, status = 'confirmed',
      source_bn = 'অ্যাডমিনের দেওয়া বাজারদর', source_en = 'Market price entered by the admin', updated_at = now()
    where key = v.rate_key;
  else
    update public.estimator_inputs set default_value = to_jsonb(p_value), updated_at = now() where key = p_key;
  end if;
end $$;
revoke all on function public.set_market_rate(text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.set_market_rate(text, numeric) to authenticated;

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('withPaint', 792, 'yes_no', null, null, '{}', false, 'true', null),
  ('withDoors', 793, 'yes_no', null, null, '{}', false, 'true', null),
  ('withTiles', 794, 'yes_no', null, null, '{}', false, 'true', null)
on conflict (key) do nothing;

update public.estimates e set inputs = '{"withPaint":true,"withDoors":true,"withTiles":true}'::jsonb || e.inputs;
