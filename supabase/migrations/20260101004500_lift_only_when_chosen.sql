-- A lift is counted only when the user chooses one, whatever the number of floors. New estimates start with "No";
-- a building of 6 floors or more is warned that it needs one. Saved estimates keep their own choice.
update public.estimator_inputs set default_value = '"no"', updated_at = now() where key = 'withLift';
