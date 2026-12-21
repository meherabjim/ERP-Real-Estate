-- The combined round (2026-12-21, the owner's main rule: count only what the user selected). Additive only.
--   * New fields, each editable on the form and as an admin default:
--     - room mode: what the room is for (room, shop, store, guard room), how many rooms in a row, the inner width and
--       length (empty: worked out from the area), the roof (concrete or tin on a steel or wood frame) with its rates;
--     - the planning limits that were fixed in the code: FAR 3.5, ground coverage 62.5% and the 20 ft narrow road rule;
--     - the load test's safety factor (2) as its own default;
--     - doors and windows of one room (count and size), the shop's rolling shutter (width, height, rate) and back door;
--     - their own switches for the water tanks, the septic tank and the damp-proof course (DPC, with its rate);
--     - electric points one by one, with a rate a point;
--     - the self-check's usual ranges a sq ft (owner, 2026-12-21): steel on piles up to 5.6 kg, without piles up to
--       5 kg, cement up to 0.56 bag; a small load-bearing job steel 0.8 to 4.1 kg, cement 0.3 to 0.9 bag, bricks 8 to
--       40, chips 0.4 to 2.5 cft;
--     - the pile raft's soil share (0.5) as an engineer's default.
--   * New defaults: generator and piling "no"; paint, electrical and water lines empty, which means "by the kind of
--     building": on for flats of 2 floors or more, off for one room or one floor (inputs.ts modeDefault).
--   * Saved estimates keep their totals: the old effect of each changed switch is written into them.

-- After roadSide.
update public.estimator_inputs set sort = sort + 3
  where sort > (select sort from public.estimator_inputs where key = 'roadSide');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'roadSide') s,
    (values ('farLimit', 1, 'number', 0.5::numeric, 20::numeric, '{}'::text[], false, '3.5'::jsonb),
            ('coverageLimit', 2, 'number', 10::numeric, 100::numeric, '{}'::text[], false, '62.5'::jsonb),
            ('narrowRoadFt', 3, 'number', 5::numeric, 100::numeric, '{}'::text[], false, '20'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After buildingType.
update public.estimator_inputs set sort = sort + 6
  where sort > (select sort from public.estimator_inputs where key = 'buildingType');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'buildingType') s,
    (values ('roomUse', 1, 'choice', null::numeric, null::numeric, array['room','shop','store','guard'], false, '"room"'::jsonb),
            ('roomCount', 2, 'integer', 1::numeric, 50::numeric, '{}'::text[], false, '1'::jsonb),
            ('roomWidth', 3, 'number', 4::numeric, 200::numeric, '{}'::text[], true, 'null'::jsonb),
            ('roomLength', 4, 'number', 4::numeric, 200::numeric, '{}'::text[], true, 'null'::jsonb),
            ('roofType', 5, 'choice', null::numeric, null::numeric, array['rcc','tin'], false, '"rcc"'::jsonb),
            ('tinFrame', 6, 'choice', null::numeric, null::numeric, array['ms','wood'], false, '"ms"'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After withWater.
update public.estimator_inputs set sort = sort + 2
  where sort > (select sort from public.estimator_inputs where key = 'withWater');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'withWater') s,
    (values ('withWaterTank', 1, 'yes_no', null::numeric, null::numeric, '{}'::text[], false, 'false'::jsonb),
            ('withSeptic', 2, 'yes_no', null::numeric, null::numeric, '{}'::text[], false, 'false'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After pileLoadTest.
update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'pileLoadTest');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'pileLoadTest') s,
    (values ('loadTestSafetyFactor', 1, 'number', 1.5::numeric, 3::numeric, '{}'::text[], false, '2'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After pileSafetyFactor.
update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'pileSafetyFactor');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'pileSafetyFactor') s,
    (values ('pileRaftSoilShare', 1, 'number', 0::numeric, 1::numeric, '{}'::text[], false, '0.5'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After openingArea.
update public.estimator_inputs set sort = sort + 9
  where sort > (select sort from public.estimator_inputs where key = 'openingArea');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'openingArea') s,
    (values ('roomDoors', 1, 'integer', 0::numeric, 10::numeric, '{}'::text[], true, 'null'::jsonb),
            ('roomWindows', 2, 'integer', 0::numeric, 20::numeric, '{}'::text[], true, 'null'::jsonb),
            ('doorWidth', 3, 'number', 0.5::numeric, 3::numeric, '{}'::text[], false, '0.9'::jsonb),
            ('doorHeight', 4, 'number', 1.5::numeric, 3::numeric, '{}'::text[], false, '2.1'::jsonb),
            ('windowWidth', 5, 'number', 0.3::numeric, 3::numeric, '{}'::text[], false, '1.2'::jsonb),
            ('windowHeight', 6, 'number', 0.3::numeric, 3::numeric, '{}'::text[], false, '1.2'::jsonb),
            ('shutterWidth', 7, 'number', 3::numeric, 60::numeric, '{}'::text[], true, 'null'::jsonb),
            ('shutterHeight', 8, 'number', 1.8::numeric, 4::numeric, '{}'::text[], false, '2.4'::jsonb),
            ('backDoor', 9, 'yes_no', null::numeric, null::numeric, '{}'::text[], false, 'false'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After overlapPct.
update public.estimator_inputs set sort = sort + 3
  where sort > (select sort from public.estimator_inputs where key = 'overlapPct');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'overlapPct') s,
    (values ('crewEarth', 1, 'number', 1::numeric, 100::numeric, '{}'::text[], false, '6'::jsonb),
            ('outEarth', 2, 'number', 0.5::numeric, 500::numeric, '{}'::text[], false, '8'::jsonb),
            ('curingDays', 3, 'number', 0::numeric, 60::numeric, '{}'::text[], false, '14'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After withDoors.
update public.estimator_inputs set sort = sort + 1
  where sort > (select sort from public.estimator_inputs where key = 'withDoors');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'withDoors') s,
    (values ('withDpc', 1, 'yes_no', null::numeric, null::numeric, '{}'::text[], false, 'true'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After rateRoof.
update public.estimator_inputs set sort = sort + 4
  where sort > (select sort from public.estimator_inputs where key = 'rateRoof');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'rateRoof') s,
    (values ('rateTinMs', 1, 'number', 0::numeric, 100000::numeric, '{}'::text[], false, '1400'::jsonb),
            ('rateTinWood', 2, 'number', 0::numeric, 100000::numeric, '{}'::text[], false, '1100'::jsonb),
            ('rateShutter', 3, 'number', 0::numeric, 100000::numeric, '{}'::text[], false, '450'::jsonb),
            ('rateDpc', 4, 'number', 0::numeric, 100000::numeric, '{}'::text[], false, '650'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- After rateElectrical.
update public.estimator_inputs set sort = sort + 2
  where sort > (select sort from public.estimator_inputs where key = 'rateElectrical');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'rateElectrical') s,
    (values ('electricPoints', 1, 'integer', 0::numeric, 500::numeric, '{}'::text[], true, 'null'::jsonb),
            ('ratePoint', 2, 'number', 0::numeric, 100000::numeric, '{}'::text[], false, '1500'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;



-- After feesAmount.
update public.estimator_inputs set sort = sort + 11
  where sort > (select sort from public.estimator_inputs where key = 'feesAmount');
insert into public.estimator_inputs (key, sort, kind, min_value, max_value, choices, optional, default_value, rate_key)
  select v.key, s.sort + v.n, v.kind, v.min_value, v.max_value, v.choices, v.optional, v.default_value, null
  from (select sort from public.estimator_inputs where key = 'feesAmount') s,
    (values ('checkSteelPilesMax', 1, 'number', 0::numeric, 20::numeric, '{}'::text[], false, '5.6'::jsonb),
            ('checkSteelMax', 2, 'number', 0::numeric, 20::numeric, '{}'::text[], false, '5'::jsonb),
            ('checkCementMax', 3, 'number', 0::numeric, 5::numeric, '{}'::text[], false, '0.56'::jsonb),
            ('lbSteelMin', 4, 'number', 0::numeric, 20::numeric, '{}'::text[], false, '0.8'::jsonb),
            ('lbSteelMax', 5, 'number', 0::numeric, 20::numeric, '{}'::text[], false, '4.1'::jsonb),
            ('lbCementMin', 6, 'number', 0::numeric, 5::numeric, '{}'::text[], false, '0.3'::jsonb),
            ('lbCementMax', 7, 'number', 0::numeric, 5::numeric, '{}'::text[], false, '0.9'::jsonb),
            ('lbBricksMin', 8, 'number', 0::numeric, 200::numeric, '{}'::text[], false, '8'::jsonb),
            ('lbBricksMax', 9, 'number', 0::numeric, 200::numeric, '{}'::text[], false, '40'::jsonb),
            ('lbChipsMin', 10, 'number', 0::numeric, 20::numeric, '{}'::text[], false, '0.4'::jsonb),
            ('lbChipsMax', 11, 'number', 0::numeric, 20::numeric, '{}'::text[], false, '2.5'::jsonb))
      as v(key, n, kind, min_value, max_value, choices, optional, default_value)
on conflict (key) do nothing;

-- New defaults.
update public.estimator_inputs set default_value = '"no"' where key in ('withGenerator', 'withPiling');
update public.estimator_inputs set optional = true, default_value = 'null' where key in ('withPaint', 'withElectrical', 'withWater');

-- Saved estimates keep their totals. A missing generator or piling choice used to mean "auto"; the water tanks and the
-- septic tank followed the water lines; paint and doors needed the old finishes switch; no DPC was counted.
update public.estimates e set inputs = '{"withGenerator":"auto","withPiling":"auto"}'::jsonb || e.inputs;
update public.estimates e set inputs = e.inputs || jsonb_build_object(
    'withWaterTank', coalesce(e.inputs->'withWater', 'false'::jsonb) = 'true'::jsonb,
    'withSeptic', coalesce(e.inputs->'withWater', 'false'::jsonb) = 'true'::jsonb,
    'withPaint', coalesce(e.inputs->'withFinishes', 'false'::jsonb) = 'true'::jsonb and coalesce(e.inputs->'withPaint', 'false'::jsonb) = 'true'::jsonb,
    'withDoors', coalesce(e.inputs->'withFinishes', 'false'::jsonb) = 'true'::jsonb and coalesce(e.inputs->'withDoors', 'false'::jsonb) = 'true'::jsonb,
    'withDpc', false)
  where not (e.inputs ? 'withDpc');
