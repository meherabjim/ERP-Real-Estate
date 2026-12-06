-- Anyone can now apply to buy a flat without investing, even before the legal text is final. Applying takes no
-- money, makes no agreement and does not hold the unit. decide_flat_request() still refuses to approve a sale
-- until the legal text is final, so no sale agreement can be made from an application before then.

create or replace function public.list_flats()
returns table (id uuid, code text, kind text, name_bn text, name_en text, floor integer, area_sqft numeric, details_bn text, details_en text,
  project_id uuid, project_name text, project_name_en text, location text, location_en text, sale_price numeric, rent_price numeric,
  can_buy boolean, can_rent boolean, photo_id uuid, requested boolean)
language sql stable security definer set search_path = pg_catalog, public, app, pg_temp as $$
  select u.id, u.code, u.kind, u.name_bn, u.name_en, u.floor, u.area_sqft, u.details_bn, u.details_en,
         u.project_id, p.name, p.name_en, p.location, p.location_en, u.sale_price, u.rent_price,
         x.free and u.sale_price is not null, x.free and u.rent_price is not null,
         (select f.id from public.files f where f.kind = 'unit_photo' and f.ref_id = u.id order by f.created_at limit 1),
         x.mine
  from public.property_units u
  left join public.projects p on p.id = u.project_id and (p.published or app.is_admin())
  cross join lateral (select app.unit_free(u.id) as free,
    exists (select 1 from public.flat_requests r where r.unit_id = u.id and r.user_id = auth.uid() and r.status = 'requested') as mine) x
  where app.role() is not null and u.published and (x.free or x.mine)
  order by u.created_at desc
$$;

create or replace function public.request_flat(p_unit uuid, p_kind text, p_price numeric, p_note text, p_agree boolean, p_request_key uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
declare v_me uuid := app.require_user(); u public.property_units; v_id uuid; v_ref text; v_price numeric; v_note text := trim(coalesce(p_note, ''));
begin
  if p_request_key is null then perform app.fail('invalid_value'); end if;
  if app.role() in ('super_admin','staff') then perform app.fail('staff_cannot_buy'); end if;
  if p_agree is not true or not app.has_consent(v_me, true) then perform app.fail('consent_required'); end if;
  if length(v_note) > 500 then perform app.fail('too_long'); end if;
  select id into v_id from public.flat_requests where user_id = v_me and request_key = p_request_key;
  if v_id is not null then return v_id; end if;
  perform pg_advisory_xact_lock(hashtext('flat_request:' || v_me::text));
  if (select count(*) from public.flat_requests where user_id = v_me and status = 'requested') >= 10 then perform app.fail('too_many_requests'); end if;
  select * into u from public.property_units where id = p_unit for update;
  if u.id is null or not u.published then perform app.fail('not_found'); end if;
  if not app.unit_free(p_unit) then perform app.fail('unit_taken'); end if;
  v_price := case p_kind when 'sale' then u.sale_price when 'rent' then u.rent_price end;
  if v_price is null then perform app.fail('listing_price'); end if;
  -- The user must have seen this exact price.
  if v_price is distinct from p_price then perform app.fail('changed_elsewhere'); end if;
  if exists (select 1 from public.flat_requests where unit_id = p_unit and user_id = v_me and status = 'requested') then
    perform app.fail('already_exists');
  end if;
  insert into public.flat_requests (unit_id, user_id, kind, price, note, terms_accepted_at, request_key)
  values (p_unit, v_me, p_kind, v_price, v_note, now(), p_request_key) returning id, ref_no into v_id, v_ref;
  perform app.notify_admins('flat_request', v_ref || ': ফ্ল্যাট বা দোকানের আবেদন এসেছে', v_ref || ': new request for a flat or shop', '/property');
  return v_id;
end $$;
