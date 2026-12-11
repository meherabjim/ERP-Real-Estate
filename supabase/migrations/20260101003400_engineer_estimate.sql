-- The estimate, the way an engineer works it out:
-- - two sands: coarse Sylhet sand for concrete, fine local sand for mortar, plaster and lean concrete
-- - stone chips or brick chips (khoa): piles always stone, lean concrete always brick chips, and the frame by the
--   number of floors unless the engineer chooses
-- - concrete 1:1.5:3 for a new estimate (8 bags of cement a m³), lean concrete 1:3:6
-- - plaster: 0.09 bags of cement and 0.013 m³ of sand a m² (12 mm, 1:4). The old 0.25 bags was about three times too much.
-- - steel waste on its own (3%)
-- - beam and slab bars, with their sizes and ring spacing
-- - grade beams, the ground floor, stairs, lift walls, parapet, and work priced as finished work (earthwork,
--   shuttering, paint, doors and windows, plumbing, electrical work, lift, generator, tanks, boundary wall)
-- - market rates for 2026 where the admin has not changed them: stone ৳7,800 a m³, labour 25%

-- Rates ---------------------------------------------------------------------------------------
insert into public.rates (key, label_bn, label_en, unit_bn, unit_en, value, status, source_bn, source_en, sort) values
  ('local_sand', 'লোকাল বালি (মিহি)', 'Local sand (fine)', '৳/ঘনমিটার', '৳/m³', 800, 'example',
   'যাচাই হয়নি; 2026 সালে প্রায় ৳17–27 প্রতি ঘনফুট', 'Not verified; about ৳17–27 a cubic foot in 2026', 25),
  ('brick_chips', 'ইটের খোয়া', 'Brick chips', '৳/ঘনমিটার', '৳/m³', 4500, 'example',
   'যাচাই হয়নি; প্রায় ৳120–140 প্রতি ঘনফুট', 'Not verified; about ৳120–140 a cubic foot', 35)
on conflict (key) do nothing;

update public.rates set label_bn = 'সিলেট বালি (মোটা)', label_en = 'Sylhet sand (coarse)',
  source_bn = 'যাচাই হয়নি; 2026 সালে প্রায় ৳37–52 প্রতি ঘনফুট', source_en = 'Not verified; about ৳37–52 a cubic foot in 2026'
where key = 'sand' and label_en = 'Sand';
update public.rates set value = 7800,
  source_bn = 'যাচাই হয়নি; ¾ ইঞ্চি পাথর 2026 সালে প্রায় ৳220 প্রতি ঘনফুট', source_en = 'Not verified; ¾ inch stone about ৳220 a cubic foot in 2026'
where key = 'stone' and value = 3200 and status = 'example';
update public.rates set value = 25,
  source_bn = 'যাচাই হয়নি; ঠিকাদারেরা সাধারণত প্রতি বর্গফুটে ৳180–250 নেন', source_en = 'Not verified; contractors usually ask ৳180–250 a sq ft'
where key = 'labour' and value = 15 and status = 'example';

-- Inputs --------------------------------------------------------------------------------------
update public.estimator_inputs set default_value = '8' where key = 'cementPerM3' and default_value = '6.5';
update public.estimator_inputs set default_value = '0.42' where key = 'sandPerM3' and default_value = '0.45';
update public.estimator_inputs set default_value = '0.84' where key = 'stonePerM3' and default_value = '0.9';
update public.estimator_inputs set min_value = 0.02 where key = 'plasterCement' and min_value = 0.05;
update public.estimator_inputs set default_value = '0.09' where key = 'plasterCement' and default_value = '0.25';
update public.estimator_inputs set default_value = '0.013' where key = 'plasterSand' and default_value = '0.024';

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key) values
  ('stairCount', 261, 'integer', 0, 4, '{}', false, '1', null),
  ('wasteSteel', 382, 'number', 0, 20, '{}', false, '3', null),                          -- %
  ('aggregate', 384, 'choice', null, null, array['auto','stone','brick'], false, '"auto"', null),
  ('rateLocalSand', 485, 'number', 1, 100000, '{}', false, '800', 'local_sand'),         -- ৳/m³
  ('rateBrickChips', 495, 'number', 1, 100000, '{}', false, '4500', 'brick_chips'),      -- ৳/m³
  ('beamBarMm', 745, 'number', 10, 32, '{}', true, 'null', null),                        -- mm
  ('beamStirrupMm', 750, 'number', 6, 16, '{}', true, 'null', null),                     -- mm
  ('beamStirrupCloseAt', 755, 'number', 50, 300, '{}', true, 'null', null),              -- mm, near the columns
  ('beamStirrupAt', 760, 'number', 50, 400, '{}', true, 'null', null),                   -- mm, in the middle
  ('slabBarMm', 765, 'number', 8, 16, '{}', true, 'null', null),                         -- mm
  ('slabBarAt', 770, 'number', 75, 450, '{}', true, 'null', null),                       -- mm, short span
  ('fillDepth', 800, 'number', 0, 3, '{}', false, '0.6', null),                          -- m of sand under the ground floor
  ('rateEarthwork', 805, 'number', 0, 100000, '{}', false, '400', null),                 -- ৳/m³
  ('rateFilling', 810, 'number', 0, 100000, '{}', false, '450', null),                   -- ৳/m³
  ('rateShuttering', 815, 'number', 0, 100000, '{}', false, '350', null),                -- ৳/m²
  ('rateRoof', 820, 'number', 0, 100000, '{}', false, '600', null),                      -- ৳/m²
  ('ratePaint', 825, 'number', 0, 100000, '{}', false, '250', null),                     -- ৳/m²
  ('rateDoors', 830, 'number', 0, 100000, '{}', false, '5000', null),                    -- ৳/m²
  ('ratePlumbing', 835, 'number', 0, 10000000, '{}', false, '60000', null),              -- ৳ a washroom or kitchen
  ('rateElectrical', 840, 'number', 0, 100000, '{}', false, '150', null),                -- ৳/sq ft
  ('rateLift', 845, 'number', 0, 100000000, '{}', false, '3500000', null),               -- ৳ each
  ('rateGenerator', 850, 'number', 0, 100000000, '{}', false, '1500000', null),          -- ৳ each
  ('rateWaterTank', 855, 'number', 0, 1000000, '{}', false, '15000', null),              -- ৳ a m³ held
  ('rateSeptic', 860, 'number', 0, 1000000, '{}', false, '4000', null),                  -- ৳ a person
  ('rateBoundary', 865, 'number', 0, 1000000, '{}', false, '7000', null)                 -- ৳/m
on conflict (key) do nothing;

-- Saved estimates get the new inputs: rates from the rates table, the rest from their defaults. Their own values stay,
-- except the plaster, which was about three times too much: it is corrected unless somebody confirmed it.
update public.estimates e set inputs =
  (select jsonb_object_agg(i.key, coalesce(to_jsonb(r.value), i.default_value))
   from public.estimator_inputs i left join public.rates r on r.key = i.rate_key
   where i.key in ('stairCount','wasteSteel','aggregate','rateLocalSand','rateBrickChips','beamBarMm','beamStirrupMm','beamStirrupCloseAt',
     'beamStirrupAt','slabBarMm','slabBarAt','fillDepth','rateEarthwork','rateFilling','rateShuttering','rateRoof','ratePaint',
     'rateDoors','ratePlumbing','rateElectrical','rateLift','rateGenerator','rateWaterTank','rateSeptic','rateBoundary'))
  || e.inputs
  || case when e.inputs -> 'plasterCement' = '0.25'::jsonb and not e.confirmed ? 'plasterCement'
       then '{"plasterCement":0.09}'::jsonb else '{}'::jsonb end
  || case when e.inputs -> 'plasterSand' = '0.024'::jsonb and not e.confirmed ? 'plasterSand'
       then '{"plasterSand":0.013}'::jsonb else '{}'::jsonb end;

-- Construction: the new materials, so a plan can be copied from an estimate ------------------
update public.build_items set label_bn = 'সিলেট বালি (মোটা)', label_en = 'Sylhet sand (coarse)' where key = 'sand' and label_en = 'Sand';
insert into public.build_items (key, category, label_bn, label_en, unit_bn, unit_en, sort) values
  ('local_sand', 'material', 'লোকাল বালি (মিহি)', 'Local sand (fine)', 'ঘনমিটার', 'm³', 21),
  ('brick_chips', 'material', 'ইটের খোয়া', 'Brick chips', 'ঘনমিটার', 'm³', 31)
on conflict (key) do nothing;
