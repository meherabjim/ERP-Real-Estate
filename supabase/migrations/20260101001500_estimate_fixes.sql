-- Corrected estimate inputs. No rows are deleted. Inputs the form no longer needs stay here, but are hidden in the app.

-- Bricks are worked out from the brick size and the joint. A number entered here is used instead.
update public.estimator_inputs set optional = true where key = 'bricksPerM3';
update public.estimator_inputs set default_value = 'null' where key = 'bricksPerM3' and default_value = '500';

-- Only a starting value until the structural engineer's design is entered.
update public.estimator_inputs set default_value = '60' where key = 'pileCount' and default_value = '16';
update public.estimator_inputs set max_value = 1.5 where key = 'pileDia' and max_value < 1.5;

-- Walls come either from the rooms or from the total entered, never from both. The room lengths may
-- not include every outer wall, so a new estimate starts with the total entered.
update public.estimator_inputs set default_value = 'false' where key = 'autoWall' and default_value = 'true';

insert into public.estimator_inputs (key, sort, kind, min_value, max_value, optional, default_value) values
  ('carpetArea', 35, 'number', 50, 10000, true, 'null'),           -- usable area of one unit, in sq ft
  ('liveLoad', 262, 'number', 0, 20, false, '2'),                  -- kN/m2, assumed for homes
  ('finishLoad', 264, 'number', 0, 10, false, '1'),                -- kN/m2, assumed
  ('brickJoint', 308, 'number', 0, 25, false, '10'),               -- mortar joint, in mm
  ('labourConcrete', 552, 'number', 0, 300, true, 'null'),         -- % of that work's materials; empty uses labourPct
  ('labourBrick', 553, 'number', 0, 300, true, 'null'),
  ('labourPlaster', 554, 'number', 0, 300, true, 'null'),
  ('labourTile', 555, 'number', 0, 300, true, 'null'),
  ('overlapPct', 660, 'number', 0, 80, false, '0');                -- 0 means one task after another

-- Saved estimates get the new inputs. Their wall length stays exactly as it was: it used to be the
-- total entered plus a change for the rooms, so that result becomes the total entered.
-- The old default of 500 bricks is replaced by the formula, unless somebody confirmed it.
update public.estimates e set inputs =
  (select jsonb_object_agg(i.key, i.default_value) from public.estimator_inputs i
   where i.key in ('carpetArea','liveLoad','finishLoad','brickJoint','labourConcrete','labourBrick','labourPlaster','labourTile','overlapPct'))
  || e.inputs
  || case when e.inputs -> 'autoWall' = 'true'::jsonb then jsonb_build_object('autoWall', false, 'wallLength',
       least(5000, greatest(0, (e.inputs ->> 'wallLength')::numeric + (e.inputs ->> 'units')::numeric * (
         ((e.inputs ->> 'bedrooms')::numeric - 3) * (e.inputs ->> 'wallPerBedroom')::numeric
         + ((e.inputs ->> 'washrooms')::numeric - 3) * (e.inputs ->> 'wallPerWashroom')::numeric
         + ((e.inputs ->> 'kitchens')::numeric - 1) * (e.inputs ->> 'wallPerKitchen')::numeric
         + ((e.inputs ->> 'balconies')::numeric - 2) * (e.inputs ->> 'wallPerBalcony')::numeric)))) else '{}'::jsonb end
  || case when e.inputs -> 'bricksPerM3' = '500'::jsonb and not e.confirmed ? 'bricksPerM3'
       then '{"bricksPerM3":null}'::jsonb else '{}'::jsonb end;
