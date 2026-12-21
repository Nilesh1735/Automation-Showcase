-- More than one drawn area, for a venue with several spaces or a second venue under the same settings. The column now
-- holds a list of areas, each a list of [latitude, longitude] corners. A guest inside any of them may pay at the counter.
alter table public.settings drop constraint settings_venue_area_check;
alter table public.settings rename column venue_area to venue_areas;
update public.settings set venue_areas = jsonb_build_array(venue_areas) where venue_areas is not null;
alter table public.settings
  add constraint settings_venue_areas_check check (
    venue_areas is null
    or (jsonb_typeof(venue_areas) = 'array' and jsonb_array_length(venue_areas) between 1 and 10)
  );
