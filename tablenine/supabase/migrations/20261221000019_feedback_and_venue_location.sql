-- Where the venue is, so paying at the counter works only for guests who are there. Empty means no check.
alter table public.settings
  add column venue_lat double precision,
  add column venue_lng double precision,
  add column venue_radius_m integer not null default 50,
  add constraint settings_venue_check check (
    (venue_lat is null and venue_lng is null)
    or (venue_lat between -90 and 90 and venue_lng between -180 and 180)
  ),
  add constraint settings_venue_radius_check check (venue_radius_m between 20 and 1000);

-- A guest's rating of a finished order: 1 to 5 stars and an optional comment, one per order. Only the server writes
-- it (after checking the order's link); owners and managers read it.
create table public.order_feedback (
  order_id uuid primary key references public.orders (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);

create index order_feedback_created_at on public.order_feedback (created_at desc);

alter table public.order_feedback enable row level security;
create policy "managers read feedback" on public.order_feedback for select to authenticated using (public.is_manager());

revoke all on table public.order_feedback from anon;
revoke insert, update, delete, truncate, references, trigger on table public.order_feedback from authenticated;
