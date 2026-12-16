-- Denial-of-service hardening (16 Dec 2026). Apply this before deploying the app code that goes with it: the new code
-- asks visitor_take for kinds and windows the previous function refuses, and refuses codes, code checks, sign-in and
-- session refreshes when the limiter can't answer. The code deployed before this migration keeps working after it.
--
-- 1. visitor_hits accepts the new kinds: verify (code checks), payment (payment steps) and refresh (staff sessions).
-- 2. visitor_take counts optional 10-minute and daily windows as well as the minute and hour, waits at most 2 s for
--    a lock, and no longer deletes old rows on every call: about one call in 50 removes up to 500 rows older than
--    25 hours, skipping rows another call holds, and tablenine_cleanup() does the rest on a schedule.
-- 3. otp_attempt allows 15 tries per code. The app lets each network make only 5 of them, so a stranger who knows a
--    guest's number can no longer use up the guest's tries.
-- 4. tablenine_cleanup() deletes old limiter rows and codes. Schedule it with pg_cron (see README).
-- 5. Table privileges that row level security already makes useless are revoked: everything from anon (the app
--    never queries as anon), and from authenticated the writes no policy allows and TRUNCATE, REFERENCES and
--    TRIGGER, which row level security doesn't cover. Reads the kitchen board's live updates need are kept.

-- 1. Kinds -------------------------------------------------------------------------------------------------------

alter table public.visitor_hits drop constraint if exists visitor_hits_kind_check;
alter table public.visitor_hits
  add constraint visitor_hits_kind_check
  check (kind in ('code', 'order', 'sign_in', 'verify', 'payment', 'refresh'));

-- 2. visitor_take ------------------------------------------------------------------------------------------------
-- Each check: {"scope": text, "visitor": 64 hex characters, "per_minute": n, "per_hour": n} with optional
-- "per_ten_minutes" and "per_day". A window is full when its n-th newest hit is inside it; that hit's time plus the
-- window is when it frees up. statement_timeout here is a backstop only: Postgres arms it when the calling statement
-- starts, so the app also stops waiting after 3 s (src/lib/limiter.ts). lock_timeout applies to the advisory locks.

create or replace function public.visitor_take(hit_kind text, checks jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '2s'
set statement_timeout = '3s'
as $$
declare
  item jsonb;
  hit_key text;
  fields text[] := array['per_minute', 'per_ten_minutes', 'per_hour', 'per_day'];
  spans interval[] := array[interval '1 minute', interval '10 minutes', interval '1 hour', interval '1 day'];
  i integer;
  frees_at timestamptz;
  window_frees_at timestamptz;
  refused_scope text;
  refused_until timestamptz;
  taken bigint[] := '{}';
  new_id bigint;
begin
  if hit_kind not in ('code', 'order', 'sign_in', 'verify', 'payment', 'refresh')
     or jsonb_typeof(checks) is distinct from 'array'
     or jsonb_array_length(checks) not between 1 and 4 then
    raise exception 'visitor_take: invalid arguments';
  end if;

  for item in select value from jsonb_array_elements(checks) loop
    if jsonb_typeof(item) is distinct from 'object'
       or coalesce((item->>'visitor') !~ '^[0-9a-f]{64}$', true)
       or coalesce(char_length(item->>'scope') not between 1 and 20, true)
       or not (item ? 'per_minute' and item ? 'per_hour') then
      raise exception 'visitor_take: invalid check';
    end if;
    for i in 1..4 loop
      if item ? fields[i]
         and (jsonb_typeof(item->fields[i]) is distinct from 'number' or (item->>fields[i]) !~ '^[1-9][0-9]{0,5}$') then
        raise exception 'visitor_take: invalid check';
      end if;
    end loop;
  end loop;

  for hit_key in
    select distinct c.value->>'visitor' from jsonb_array_elements(checks) as c(value) order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('visitor_take|' || hit_kind || '|' || hit_key, 0));
  end loop;

  for item in select value from jsonb_array_elements(checks) loop
    hit_key := item->>'visitor';
    frees_at := null;
    for i in 1..4 loop
      continue when not item ? fields[i];
      window_frees_at := null;
      select h.created_at + spans[i] into window_frees_at
        from public.visitor_hits as h
       where h.kind = hit_kind and h.visitor = hit_key and h.created_at > now() - spans[i]
       order by h.created_at desc
       offset (item->>fields[i])::integer - 1
       limit 1;
      frees_at := greatest(frees_at, window_frees_at);
    end loop;
    if frees_at is not null and (refused_until is null or frees_at > refused_until) then
      refused_until := frees_at;
      refused_scope := item->>'scope';
    end if;
  end loop;

  if refused_until is not null then
    return jsonb_build_object(
      'ok', false,
      'scope', refused_scope,
      'retry_after', greatest(1, ceil(extract(epoch from refused_until - now())))::integer
    );
  end if;

  for item in select value from jsonb_array_elements(checks) loop
    insert into public.visitor_hits (kind, visitor) values (hit_kind, item->>'visitor') returning id into new_id;
    taken := taken || new_id;
  end loop;

  if random() < 0.02 then
    delete from public.visitor_hits
     where id in (
       select id from public.visitor_hits
        where created_at < now() - interval '25 hours'
        order by created_at
        limit 500
        for update skip locked
     );
  end if;

  return jsonb_build_object('ok', true, 'ids', to_jsonb(taken));
end;
$$;

revoke execute on function public.visitor_take(text, jsonb) from public, anon, authenticated;
grant execute on function public.visitor_take(text, jsonb) to service_role;

-- 3. otp_attempt -------------------------------------------------------------------------------------------------

create or replace function public.otp_attempt(challenge uuid)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  update public.otp_challenges
     set attempts = attempts + 1
   where id = challenge
     and attempts < 15
     and verified_at is null
     and expires_at > now()
  returning attempts
$$;

revoke execute on function public.otp_attempt(uuid) from public, anon, authenticated;
grant execute on function public.otp_attempt(uuid) to service_role;

-- 4. Cleanup -----------------------------------------------------------------------------------------------------
-- Limiter rows are needed for a day (the daily windows), codes for a day (the per-number and site-wide daily counts);
-- both are kept a little longer than that.

create or replace function public.tablenine_cleanup()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  hits integer;
  codes integer;
begin
  delete from public.visitor_hits where created_at < now() - interval '25 hours';
  get diagnostics hits = row_count;
  delete from public.otp_challenges where created_at < now() - interval '2 days';
  get diagnostics codes = row_count;
  return jsonb_build_object('visitor_hits', hits, 'otp_challenges', codes);
end;
$$;

revoke execute on function public.tablenine_cleanup() from public, anon, authenticated;
grant execute on function public.tablenine_cleanup() to service_role;

-- 5. Privileges --------------------------------------------------------------------------------------------------
-- anon: the app only ever uses the publishable key as a signed-in staff member (authenticated). The server uses the
-- secret key (service_role), which these statements don't touch.

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- authenticated: what the policies in 20261214000001_init.sql allow stays; writes no policy allows go.
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke insert, delete on table public.settings from authenticated;
revoke insert, delete on table public.guests from authenticated;
revoke insert, delete on table public.orders from authenticated;
revoke insert, update, delete on table public.order_items from authenticated;
revoke update, delete on table public.offer_campaigns from authenticated;
