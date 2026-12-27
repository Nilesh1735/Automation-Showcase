-- Campaigns hold when Meta can't take messages, instead of failing everyone left on the list, and the scheduler
-- leaves a mark each minute so a health check can tell when it has stopped.

alter table public.campaigns
  drop constraint campaigns_status_check,
  -- paused: held for a day without getting through, so someone has to press Continue.
  add constraint campaigns_status_check check (status in ('scheduled', 'sending', 'paused', 'done', 'cancelled')),
  add column hold_until timestamptz,
  add column hold_reason text not null default '' check (char_length(hold_reason) <= 500),
  add column holds integer not null default 0 check (holds >= 0),
  add column held_since timestamptz;

alter table public.campaign_recipients
  -- Tries that Meta couldn't take. Whoever has the fewest goes next, so one number can't block the rest.
  add column tries smallint not null default 0 check (tries >= 0);

alter table public.settings add column last_tick_at timestamptz;
