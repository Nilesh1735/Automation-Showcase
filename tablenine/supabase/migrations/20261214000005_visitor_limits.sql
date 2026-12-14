-- Per-visitor limits for phone codes, orders and staff sign-in. The visitor is a keyed hash of their IP, never the
-- IP itself. Rows older than an hour are removed as new ones arrive.

create table public.visitor_hits (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('code', 'order', 'sign_in')),
  visitor text not null check (char_length(visitor) = 64),
  created_at timestamptz not null default now()
);

create index visitor_hits_lookup on public.visitor_hits (kind, visitor, created_at);
create index visitor_hits_age on public.visitor_hits (created_at);

alter table public.visitor_hits enable row level security;
revoke all on table public.visitor_hits from public, anon, authenticated;

-- Records one hit, then counts this visitor's hits of this kind in the last minute and hour (including the new one),
-- so requests that arrive together all see each other. Returns whether the visitor is still within both limits.
create or replace function public.visitor_hit(hit_kind text, hit_visitor text, per_minute integer, per_hour integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  last_minute integer;
  last_hour integer;
begin
  delete from public.visitor_hits where created_at < now() - interval '1 hour';
  insert into public.visitor_hits (kind, visitor) values (hit_kind, hit_visitor);
  select count(*) filter (where created_at > now() - interval '1 minute'), count(*)
    into last_minute, last_hour
    from public.visitor_hits
   where kind = hit_kind and visitor = hit_visitor and created_at > now() - interval '1 hour';
  return last_minute <= per_minute and last_hour <= per_hour;
end;
$$;

revoke execute on function public.visitor_hit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.visitor_hit(text, text, integer, integer) to service_role;
