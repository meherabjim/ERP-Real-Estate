-- The estimate page needs the soil report's capacity for every pile size it tries (24 sizes). One call returns them
-- all, in the order asked, instead of 24 calls. Each value is the same as pile_capacity() gives for that size.
create function public.pile_capacities(p_report uuid, p_pile_type text, p_sizes jsonb)
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  if jsonb_typeof(p_sizes) is distinct from 'array' then perform app.fail('invalid_sizes'); end if;
  if jsonb_array_length(p_sizes) > 50 then perform app.fail('too_many_sizes'); end if;
  return coalesce((
    select jsonb_agg(public.pile_capacity(p_report, p_pile_type, (s ->> 'diameter')::numeric, (s ->> 'length')::numeric) order by n)
    from jsonb_array_elements(p_sizes) with ordinality as t(s, n)
  ), '[]'::jsonb);
end $$;

revoke all on function public.pile_capacities(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.pile_capacities(uuid, text, jsonb) to authenticated;
