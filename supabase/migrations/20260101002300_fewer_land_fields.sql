-- The land form asks only for what is needed, with sensible limits (the owner's decision, 2026-12-06).
-- * The sub-registry office and the mutation case number are already on the deed and the DCR, so they are hidden.
--   Answers already given are kept, and an admin can show the fields again under Configuration.
-- * A number can have a highest value, and can be required to be a whole number, so a typing mistake such as
--   1,76,43,05,948 owners is refused.

update public.form_fields set active = false where key in ('sub_registry', 'mutation_case');

alter table public.form_fields add column max_value numeric check (max_value is null or max_value > 0);
alter table public.form_fields add column whole boolean not null default false;

update public.form_fields set max_value = 100, whole = true where key = 'owners_count';
update public.form_fields set max_value = 10000 where key = 'area_katha';
update public.form_fields set max_value = 500 where key = 'road_width';
update public.form_fields set max_value = 100000000000 where key = 'expected_price';

create or replace function app.form_problem(p_form jsonb, p_complete boolean) returns text
language plpgsql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare f public.form_fields; v jsonb; v_key text; v_text text;
begin
  if p_form is null or jsonb_typeof(p_form) <> 'object' then return 'form'; end if;
  -- A field that was switched off later keeps its old value, so any known key is fine.
  select k into v_key from jsonb_object_keys(p_form) k
  where not exists (select 1 from public.form_fields where key = k) limit 1;
  if v_key is not null then return v_key; end if;
  for f in select * from public.form_fields where active order by sort loop
    v := p_form -> f.key;
    v_text := trim(coalesce(p_form ->> f.key, ''));
    if v is null or v = 'null'::jsonb or v_text = '' or (f.type = 'checkbox' and v = 'false'::jsonb) then
      if p_complete and f.required then return f.key; end if;
      if v is not null and v <> 'null'::jsonb and jsonb_typeof(v) not in ('string','boolean') then return f.key; end if;
      continue;
    end if;
    if f.type = 'number' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 then return f.key; end if;
      if f.max_value is not null and (v #>> '{}')::numeric > f.max_value then return f.key; end if;
      if f.whole and (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then return f.key; end if;
    elsif f.type = 'checkbox' then
      if jsonb_typeof(v) <> 'boolean' then return f.key; end if;
    elsif jsonb_typeof(v) <> 'string' or length(v_text) > 2000 then
      return f.key;
    elsif f.type = 'date' and (v_text !~ '^\d{4}-\d{2}-\d{2}$' or not app.is_date(v_text)) then
      return f.key;
    elsif f.type = 'select' and not exists (select 1 from jsonb_array_elements(f.options) o where o ->> 'value' = v_text) then
      return f.key;
    end if;
  end loop;
  return null;
end $$;
