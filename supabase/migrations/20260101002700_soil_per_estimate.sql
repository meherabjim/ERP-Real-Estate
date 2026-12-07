-- Soil reports belong to one place only (the owner's request, 2026-12-07).
-- - A report without a project is the paper of the one estimate it was uploaded for. No other estimate can use it.
-- - A report with a project stays with that project (this was already checked when saving an estimate).
-- - A landowner can add a soil test report to a land application, if they have one.
-- - The engineer's bars can be entered in an estimate: bar sizes, numbers, spacing and cover. Left empty, the usual
--   rules are used, so every estimate keeps its numbers.

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, optional, default_value) values
  ('pileBarMm', 700, 'number', 10, 32, true, 'null'),        -- mm
  ('pileBars', 705, 'integer', 4, 40, true, 'null'),
  ('pileTieMm', 710, 'number', 6, 16, true, 'null'),         -- mm
  ('pileTieCloseAt', 715, 'number', 40, 300, true, 'null'),  -- mm, near the head
  ('pileTieAt', 720, 'number', 40, 400, true, 'null'),       -- mm, elsewhere
  ('pileCover', 725, 'number', 25, 150, true, 'null'),       -- mm
  ('columnBarMm', 730, 'number', 12, 32, true, 'null'),      -- mm
  ('columnBars', 735, 'integer', 4, 40, true, 'null'),
  ('columnTieAt', 740, 'number', 50, 300, true, 'null')      -- mm, the middle part of each floor
on conflict (key) do nothing;

insert into public.document_types (key, label_bn, label_en, required, sort) values
  ('soil_test', 'মাটি পরীক্ষার রিপোর্ট (থাকলে)', 'Soil test report (if you have one)', false, 200)
on conflict (key) do nothing;

alter function public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb, uuid) rename to save_estimate_2600;
alter function public.save_estimate_2600(uuid, integer, text, uuid, jsonb, jsonb, uuid) set schema app;

create function public.save_estimate(p_id uuid, p_revision integer, p_name text, p_project uuid,
  p_inputs jsonb, p_confirmed jsonb, p_soil_report uuid default null) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app, pg_temp as $$
begin
  -- Only a report without a project. The older checks (such as a report for another project) come first.
  if p_soil_report is not null and p_project is null
     and exists (select 1 from public.soil_reports where id = p_soil_report and project_id is null
                 and created_by = coalesce((select created_by from public.estimates where id = p_id), app.require_user())) then
    -- One at a time, so two estimates cannot take the same report at the same moment.
    perform pg_advisory_xact_lock(hashtext('soil-estimate:' || p_soil_report::text));
    if exists (select 1 from public.estimates
               where soil_report_id = p_soil_report and not archived and id is distinct from p_id) then
      perform app.fail('soil_other_estimate');
    end if;
  end if;
  return app.save_estimate_2600(p_id, p_revision, p_name, p_project, p_inputs, p_confirmed, p_soil_report);
end $$;

revoke all on function
  app.save_estimate_2600(uuid, integer, text, uuid, jsonb, jsonb, uuid), public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb, uuid)
from public, anon, authenticated, service_role;
grant execute on function public.save_estimate(uuid, integer, text, uuid, jsonb, jsonb, uuid) to authenticated;

-- Steel by bar size in construction. Rods are bought by size, and the estimate's bar lists give the sizes.
-- The old "steel rod" item stays for steel whose size is not given (and for everything already recorded).
update public.build_items set label_bn = 'রড (মাপ উল্লেখ ছাড়া)', label_en = 'Steel rod (size not given)' where key = 'steel';
insert into public.build_items (key, category, label_bn, label_en, unit_bn, unit_en, sort) values
  ('steel_8',  'material', 'রড 8 মিমি',  'Steel rod 8 mm',  'কেজি', 'kg', 41),
  ('steel_10', 'material', 'রড 10 মিমি', 'Steel rod 10 mm', 'কেজি', 'kg', 42),
  ('steel_12', 'material', 'রড 12 মিমি', 'Steel rod 12 mm', 'কেজি', 'kg', 43),
  ('steel_16', 'material', 'রড 16 মিমি', 'Steel rod 16 mm', 'কেজি', 'kg', 44),
  ('steel_20', 'material', 'রড 20 মিমি', 'Steel rod 20 mm', 'কেজি', 'kg', 45),
  ('steel_25', 'material', 'রড 25 মিমি', 'Steel rod 25 mm', 'কেজি', 'kg', 46)
on conflict (key) do nothing;
