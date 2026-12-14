-- The land area comes first: only with it can the app tell whether the flats asked for fit on the land. It moves to the
-- top of the layout (before the number of floors, sort 10). The form asks for it; the database still lets it be empty,
-- as there is no default land area and older estimates without it must still open.
update public.estimator_inputs set sort = 5, updated_at = now() where key = 'plotKatha';
