-- Section 16 of the estimate plan: without a soil report the piles are always worked out on an assumed side friction
-- (no tick box). The assumed friction comes down from 15 to 6 kN/m²: the two Dhaka soil reports allow 6 to 11 kN/m²
-- for 16 to 24 inch piles 40 to 80 ft long (see the 8 Dec note in design.ts). It stays an engineer's field.
-- Saved estimates keep the value they were saved with.
update public.estimator_inputs set default_value = '6' where key = 'pileFriction';
