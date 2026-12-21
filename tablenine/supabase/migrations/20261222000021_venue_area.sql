-- A drawn area around the venue, as a list of [latitude, longitude] corners. When set, paying at the counter works
-- only for guests inside it, instead of within a distance of one point. Empty means the point (or no check) is used.
alter table public.settings
  add column venue_area jsonb,
  add constraint settings_venue_area_check check (
    venue_area is null
    or (jsonb_typeof(venue_area) = 'array' and jsonb_array_length(venue_area) between 3 and 20)
  );
