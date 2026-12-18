-- SyncNine Console: the Studio's list of SyncNine clients, their Basic plan subscriptions and UPI payments.
-- Only the Studio's own team signs in. Clients reach two things without signing in, both through functions the server
-- calls with the secret key: their pay page (with the invoice's own key) and the licence check (with their copy's key).

-- Staff ------------------------------------------------------------------------------------------------------------

create type public.staff_role as enum ('owner', 'admin');

create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role public.staff_role not null default 'admin',
  created_at timestamptz not null default now()
);

-- Security definer so policies can ask without the staff table's own policy recursing.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid())
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role in ('owner', 'admin'))
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner')
$$;

revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_owner() to authenticated;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;


-- Settings: the plan, prices and where payments go ---------------------------------------------------------------

create table public.settings (
  id boolean primary key default true check (id),
  seller_name text not null default 'AgentNine Studio' check (char_length(seller_name) between 1 and 80),
  plan_name text not null default 'Basic' check (char_length(plan_name) between 1 and 40),
  -- Set by the owner. No payment link can be made for a cycle until its price is set.
  monthly_price_paise integer check (monthly_price_paise between 100 and 100000000),
  yearly_price_paise integer check (yearly_price_paise between 100 and 1000000000),
  upi_id text not null default 'nileshraj1735@okaxis'
    check (upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,63}$'),
  -- The name UPI apps show beside the UPI ID. Empty means the seller name.
  payee_name text not null default '' check (char_length(payee_name) <= 80),
  -- Days after the paid period ends before a client's copy pauses.
  grace_days integer not null default 7 check (grace_days between 0 and 60),
  -- Days before the paid period ends when a client shows as due and their copy shows a reminder.
  reminder_days integer not null default 7 check (reminder_days between 1 and 30),
  -- With a GSTIN, receipts are titled "Tax invoice".
  gstin text not null default '' check (gstin = '' or gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  updated_at timestamptz not null default now()
);

create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();
insert into public.settings default values;

-- Dates are business dates in India.
create or replace function public.business_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- Clients ------------------------------------------------------------------------------------------------------------

create type public.billing_cycle as enum ('monthly', 'yearly');

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  contact_name text not null default '' check (char_length(contact_name) <= 120),
  -- WhatsApp number with country code, digits only.
  phone text not null default '' check (phone = '' or phone ~ '^[0-9]{8,15}$'),
  email text not null default '' check (char_length(email) <= 254),
  -- The address of the client's SyncNine copy.
  site_url text not null default '' check (site_url = '' or site_url ~ '^https://[a-z0-9.-]+(:[0-9]+)?$'),
  cycle public.billing_cycle not null default 'monthly',
  free_until date,
  paid_until date,
  -- Paused by hand, whatever the dates say.
  paused boolean not null default false,
  cancelled_at timestamptz,
  -- SHA-256 of the copy's licence key. The key itself is shown once and never stored.
  licence_hash text unique check (licence_hash ~ '^[0-9a-f]{64}$'),
  licence_checked_at timestamptz,
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now()
);

create index clients_name_idx on public.clients (lower(name));

/*
 * A subscription's state on a day. cancelled and paused are set by hand. Otherwise, from the later of the free and
 * paid dates: no date yet is unpaid; within reminder_days of the end is due; after the end is overdue for grace_days,
 * then expired. The licence check, the lists and the dashboard all use this one function.
 */
create or replace function public.subscription_status(
  p_free_until date,
  p_paid_until date,
  p_paused boolean,
  p_cancelled_at timestamptz,
  p_grace_days integer,
  p_reminder_days integer,
  p_today date
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_cancelled_at is not null then 'cancelled'
    when p_paused then 'paused'
    when greatest(p_free_until, p_paid_until) is null then 'unpaid'
    when p_today > greatest(p_free_until, p_paid_until) + p_grace_days then 'expired'
    when p_today > greatest(p_free_until, p_paid_until) then 'overdue'
    when p_today > greatest(p_free_until, p_paid_until) - p_reminder_days then 'due'
    when p_paid_until is null or p_paid_until < p_free_until then 'trial'
    else 'active'
  end
$$;

-- Invoices -----------------------------------------------------------------------------------------------------------

create type public.invoice_status as enum ('open', 'client_says_paid', 'paid', 'cancelled');

create sequence public.invoice_numbers;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  number integer not null unique default nextval('public.invoice_numbers'),
  cycle public.billing_cycle not null,
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  amount_paise integer not null check (amount_paise between 100 and 1000000000),
  status public.invoice_status not null default 'open',
  -- The 12-digit UPI reference the client types after paying, to match in the UPI app.
  utr text not null default '' check (utr = '' or utr ~ '^[0-9]{12}$'),
  claimed_at timestamptz,
  paid_at timestamptz,
  marked_by uuid references public.staff (user_id) on delete set null,
  -- In the pay link. 64 hex characters from two random UUIDs (244 random bits).
  access_key text not null default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
    check (access_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create index invoices_client_idx on public.invoices (client_id, created_at desc);
create index invoices_status_idx on public.invoices (status, created_at desc);

-- What happened, for the client page.
create table public.events (
  id bigint generated always as identity primary key,
  client_id uuid references public.clients (id) on delete cascade,
  invoice_id uuid references public.invoices (id) on delete set null,
  actor uuid references public.staff (user_id) on delete set null,
  kind text not null check (kind in (
    'client_added', 'details_changed', 'link_made', 'client_says_paid', 'marked_paid', 'link_cancelled', 'paused',
    'resumed', 'cancelled', 'reopened', 'key_made', 'dates_changed'
  )),
  detail text not null default '' check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);

create index events_client_idx on public.events (client_id, created_at desc);

-- Every client with its status and last payment, for the lists. Runs as the caller, so the policies apply.
create view public.client_overview with (security_invoker = true) as
select
  c.id, c.name, c.contact_name, c.phone, c.email, c.site_url, c.cycle, c.free_until, c.paid_until, c.paused,
  c.cancelled_at, c.licence_checked_at, c.notes, c.created_at, c.licence_hash is not null as has_licence,
  greatest(c.free_until, c.paid_until) as covered_until,
  public.subscription_status(
    c.free_until, c.paid_until, c.paused, c.cancelled_at, s.grace_days, s.reminder_days, public.business_today()
  ) as status,
  (select max(i.paid_at) from public.invoices i where i.client_id = c.id and i.status = 'paid') as last_paid_at
from public.clients c
cross join public.settings s;

/*
 * The period the client's next payment pays for: from the day after their paid (or free) time ends, or from today
 * when that ended more than grace_days ago (a lapsed client doesn't pay for the time they had no service).
 */
create or replace function public.next_period(p_client uuid, p_cycle public.billing_cycle)
returns table (period_start date, period_end date)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_base date;
  v_grace integer;
  v_today date := public.business_today();
begin
  select greatest(c.free_until, c.paid_until) into v_base from public.clients c where c.id = p_client;
  select s.grace_days into v_grace from public.settings s where s.id;
  if v_base is null or v_base < v_today - v_grace then
    v_base := v_today - 1;
  end if;
  period_start := v_base + 1;
  period_end := (period_start + case when p_cycle = 'yearly' then interval '1 year' else interval '1 month' end)::date - 1;
  return next;
end;
$$;

-- A payment link for the client's next period at the current price.
create or replace function public.create_invoice(p_client uuid)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_client public.clients;
  v_price integer;
  v_period record;
  v_id uuid;
begin
  select * into v_client from public.clients where id = p_client;
  if not found then raise exception 'create_invoice: client not found'; end if;
  if v_client.cancelled_at is not null then raise exception 'create_invoice: client cancelled'; end if;
  select case when v_client.cycle = 'yearly' then s.yearly_price_paise else s.monthly_price_paise end
    into v_price from public.settings s where s.id;
  if v_price is null then raise exception 'create_invoice: no price for this cycle'; end if;
  select * into v_period from public.next_period(p_client, v_client.cycle);
  insert into public.invoices (client_id, cycle, period_start, period_end, amount_paise)
  values (p_client, v_client.cycle, v_period.period_start, v_period.period_end, v_price)
  returning id into v_id;
  insert into public.events (client_id, invoice_id, actor, kind) values (p_client, v_id, auth.uid(), 'link_made');
  return v_id;
end;
$$;

-- Marks a payment received: the client is paid up to the end of the period, worked out again on the day it's marked.
create or replace function public.mark_invoice_paid(p_invoice uuid)
returns date
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_period record;
begin
  select * into v_invoice from public.invoices where id = p_invoice for update;
  if not found then raise exception 'mark_invoice_paid: invoice not found'; end if;
  if v_invoice.status = 'paid' then return v_invoice.period_end; end if;
  if v_invoice.status = 'cancelled' then raise exception 'mark_invoice_paid: invoice cancelled'; end if;
  perform 1 from public.clients where id = v_invoice.client_id for update;
  select * into v_period from public.next_period(v_invoice.client_id, v_invoice.cycle);
  update public.invoices
     set status = 'paid', paid_at = now(), marked_by = auth.uid(),
         period_start = v_period.period_start, period_end = v_period.period_end
   where id = p_invoice;
  update public.clients set paid_until = v_period.period_end where id = v_invoice.client_id;
  insert into public.events (client_id, invoice_id, actor, kind, detail)
  values (v_invoice.client_id, p_invoice, auth.uid(), 'marked_paid', 'Paid until ' || to_char(v_period.period_end, 'DD Mon YYYY'));
  return v_period.period_end;
end;
$$;

revoke execute on function public.next_period(uuid, public.billing_cycle) from public, anon;
revoke execute on function public.create_invoice(uuid) from public, anon;
revoke execute on function public.mark_invoice_paid(uuid) from public, anon;
grant execute on function public.next_period(uuid, public.billing_cycle) to authenticated;
grant execute on function public.create_invoice(uuid) to authenticated;
grant execute on function public.mark_invoice_paid(uuid) to authenticated;

-- For clients, through the server (secret key only) -----------------------------------------------------------------

-- What a pay page shows, only with the invoice's own key.
create or replace function public.invoice_for_payment(p_invoice uuid, p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'number', i.number, 'status', i.status, 'amount_paise', i.amount_paise, 'cycle', i.cycle,
    'period_start', i.period_start, 'period_end', i.period_end, 'claimed_at', i.claimed_at, 'paid_at', i.paid_at,
    'utr', i.utr, 'client_name', c.name, 'plan_name', s.plan_name, 'seller_name', s.seller_name,
    'upi_id', s.upi_id, 'payee_name', case when s.payee_name = '' then s.seller_name else s.payee_name end,
    'gstin', s.gstin
  )
  from public.invoices i
  join public.clients c on c.id = i.client_id
  cross join public.settings s
  where i.id = p_invoice and i.access_key = p_key
$$;

-- "I've paid" from the pay page. Answers the invoice's status after, or null for a wrong key.
create or replace function public.claim_invoice_paid(p_invoice uuid, p_key text, p_utr text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
begin
  if p_utr !~ '^[0-9]{12}$' then raise exception 'claim_invoice_paid: invalid reference'; end if;
  select * into v_invoice from public.invoices where id = p_invoice and access_key = p_key for update;
  if not found then return null; end if;
  if v_invoice.status <> 'open' then return v_invoice.status::text; end if;
  update public.invoices set status = 'client_says_paid', utr = p_utr, claimed_at = now() where id = p_invoice;
  insert into public.events (client_id, invoice_id, kind, detail)
  values (v_invoice.client_id, p_invoice, 'client_says_paid', 'UPI reference ' || p_utr);
  return 'client_says_paid';
end;
$$;

/*
 * A client copy's hourly check, by the SHA-256 of its licence key. Answers its status, how long it is covered, and
 * the newest unpaid payment link (id and key), or null for an unknown key.
 */
create or replace function public.licence_status(p_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_client public.client_overview;
  v_grace integer;
  v_invoice record;
begin
  if p_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select o.* into v_client
    from public.client_overview o join public.clients c on c.id = o.id
   where c.licence_hash = p_hash;
  if not found then return null; end if;
  update public.clients set licence_checked_at = now() where id = v_client.id;
  select s.grace_days into v_grace from public.settings s where s.id;
  select i.id, i.access_key, i.status into v_invoice
    from public.invoices i
   where i.client_id = v_client.id and i.status in ('open', 'client_says_paid')
   order by i.created_at desc
   limit 1;
  return jsonb_build_object(
    'status', v_client.status,
    'covered_until', v_client.covered_until,
    'pauses_after', v_client.covered_until + v_grace,
    'invoice_id', v_invoice.id,
    'invoice_key', v_invoice.access_key,
    'invoice_status', v_invoice.status
  );
end;
$$;

revoke execute on function public.invoice_for_payment(uuid, text) from public, anon, authenticated;
revoke execute on function public.claim_invoice_paid(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.licence_status(text) from public, anon, authenticated;
grant execute on function public.invoice_for_payment(uuid, text) to service_role;
grant execute on function public.claim_invoice_paid(uuid, text, text) to service_role;
grant execute on function public.licence_status(text) to service_role;

-- Per-network limits (sign-in, session refresh and pay-page claims), as in TableNine ------------------------------------------------

create table public.visitor_hits (
  id bigint generated always as identity primary key,
  kind text not null,
  visitor text not null,
  created_at timestamptz not null default now()
);

create index visitor_hits_lookup on public.visitor_hits (kind, visitor, created_at);
create index visitor_hits_age on public.visitor_hits (created_at);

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
  if hit_kind not in ('sign_in', 'refresh', 'pay')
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

-- Policies -----------------------------------------------------------------------------------------------------------

alter table public.staff enable row level security;
alter table public.settings enable row level security;
alter table public.clients enable row level security;
alter table public.invoices enable row level security;
alter table public.events enable row level security;
alter table public.visitor_hits enable row level security;

-- Nobody signed out reads anything. Limiter hits are for the server's secret key only.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on table public.visitor_hits from authenticated;

create policy "staff read staff" on public.staff for select to authenticated using (public.is_staff());
create policy "owner manages staff" on public.staff for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

create policy "staff read settings" on public.settings for select to authenticated using (public.is_staff());
create policy "owner updates settings" on public.settings for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

create policy "staff read clients" on public.clients for select to authenticated using (public.is_staff());
create policy "staff add clients" on public.clients for insert to authenticated with check (public.is_staff());
create policy "staff update clients" on public.clients for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff read invoices" on public.invoices for select to authenticated using (public.is_staff());
create policy "staff add invoices" on public.invoices for insert to authenticated with check (public.is_staff());
create policy "staff update invoices" on public.invoices for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff read events" on public.events for select to authenticated using (public.is_staff());
create policy "staff add events" on public.events for insert to authenticated with check (public.is_staff());

-- Clients, invoices and the log are kept: cancel instead of deleting. Settings stay one row.
revoke delete on table public.clients, public.invoices, public.events, public.settings from authenticated;
revoke insert on table public.settings from authenticated;
revoke update on table public.events from authenticated;
-- Invoice numbers, amounts and keys are set by create_invoice; staff change only the status fields.
revoke update on table public.invoices from authenticated;
grant update (status, paid_at, marked_by, period_start, period_end) on table public.invoices to authenticated;
