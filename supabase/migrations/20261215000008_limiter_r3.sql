-- Per-visitor limits, round 3. The app now checks two keys at once for diners: one for the browser (a random
-- cookie) and a higher one for the network (an IPv4 address, or an IPv6 /64), so guests sharing a restaurant's or
-- cafe's Wi-Fi are counted one by one, with the network limit as a backstop. Staff sign-in uses the network key only.
--
-- visitor_take records a hit only when every key is within its limits, so refused requests don't extend a lockout.
-- When a request is refused it says which key was over (scope) and how many seconds until it frees up, so the
-- message can be honest about how long to wait. Calls for the same key wait on a transaction lock, so requests sent
-- together can't all pass. visitor_release removes hits for a request that was then refused for another reason.
--
-- visitor_hit from 20261214000005 is left in place so the code deployed before this migration keeps working; nothing
-- in the new code calls it.

create or replace function public.visitor_take(hit_kind text, checks jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  item jsonb;
  hit_key text;
  minute_limit integer;
  hour_limit integer;
  minute_count integer;
  hour_count integer;
  frees_at timestamptz;
  minute_frees_at timestamptz;
  refused_scope text;
  refused_until timestamptz;
  taken bigint[] := '{}';
  new_id bigint;
begin
  if hit_kind not in ('code', 'order', 'sign_in')
     or jsonb_typeof(checks) is distinct from 'array'
     or jsonb_array_length(checks) not between 1 and 4 then
    raise exception 'visitor_take: invalid arguments';
  end if;

  for hit_key in
    select distinct c.value->>'visitor' from jsonb_array_elements(checks) as c(value) order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('visitor_take|' || hit_kind || '|' || hit_key, 0));
  end loop;

  delete from public.visitor_hits where created_at < now() - interval '1 hour';

  for item in select value from jsonb_array_elements(checks) loop
    hit_key := item->>'visitor';
    minute_limit := (item->>'per_minute')::integer;
    hour_limit := (item->>'per_hour')::integer;
    if coalesce(hit_key !~ '^[0-9a-f]{64}$' or minute_limit < 1 or hour_limit < 1, true) then
      raise exception 'visitor_take: invalid check';
    end if;

    select count(*) filter (where created_at > now() - interval '1 minute'), count(*)
      into minute_count, hour_count
      from public.visitor_hits
     where kind = hit_kind and visitor = hit_key and created_at > now() - interval '1 hour';

    frees_at := null;
    if hour_count >= hour_limit then
      select created_at + interval '1 hour' into frees_at
        from public.visitor_hits
       where kind = hit_kind and visitor = hit_key and created_at > now() - interval '1 hour'
       order by created_at desc
       limit 1 offset hour_limit - 1;
    end if;
    if minute_count >= minute_limit then
      select created_at + interval '1 minute' into minute_frees_at
        from public.visitor_hits
       where kind = hit_kind and visitor = hit_key and created_at > now() - interval '1 minute'
       order by created_at desc
       limit 1 offset minute_limit - 1;
      frees_at := greatest(frees_at, minute_frees_at);
    end if;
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
  return jsonb_build_object('ok', true, 'ids', to_jsonb(taken));
end;
$$;

create or replace function public.visitor_release(hit_ids bigint[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.visitor_hits where id = any(hit_ids[1:4]);
$$;

revoke execute on function public.visitor_take(text, jsonb) from public, anon, authenticated;
grant execute on function public.visitor_take(text, jsonb) to service_role;
revoke execute on function public.visitor_release(bigint[]) from public, anon, authenticated;
grant execute on function public.visitor_release(bigint[]) to service_role;
