/*
 * The copy's SyncNine subscription, as the SyncNine Console last reported it. Only copies with CONSOLE_URL and
 * LICENSE_KEY set check in; on other copies this row is never read.
 *
 * Only the server writes it (the hourly licence check, with the secret key), and only the server reads it, so staff
 * can't change their own subscription through the API: no policies, and no table rights for anon or authenticated.
 */
create table public.subscription (
  id boolean primary key default true check (id),
  -- Until the first check answers, a copy runs as normal: a failed or missing check never pauses anyone.
  status text not null default 'active'
    check (status in ('unpaid', 'trial', 'active', 'due', 'overdue', 'expired', 'paused', 'cancelled')),
  covered_until date,
  pauses_after date,
  pay_url text not null default '' check (pay_url = '' or (pay_url ~ '^https?://' and char_length(pay_url) <= 500)),
  checked_at timestamptz,
  tried_at timestamptz,
  problem text not null default '' check (char_length(problem) <= 300)
);

insert into public.subscription default values;

alter table public.subscription enable row level security;
revoke all on table public.subscription from anon, authenticated;
