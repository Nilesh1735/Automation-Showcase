-- The launch offer: a percent off the monthly price for a set number of clients. A client keeps it until their
-- subscription is cancelled, which opens their place for someone else.

alter table public.settings
  add column offer_percent integer not null default 20 check (offer_percent between 1 and 90),
  -- 0 stops giving the offer. Clients who already have it keep it.
  add column offer_places integer not null default 20 check (offer_places between 0 and 1000);

-- The Basic plan's monthly price, unless the owner has already set one.
update public.settings set monthly_price_paise = 349900 where monthly_price_paise is null;

alter table public.clients
  add column offer boolean not null default false,
  add constraint clients_offer_is_monthly check (not offer or cycle = 'monthly');

create index clients_offer_idx on public.clients (id) where offer;

-- What the price was when the link was made, so the pay page and receipt can show the discount.
alter table public.invoices
  add column list_price_paise integer check (list_price_paise between 100 and 1000000000),
  add column discount_percent integer not null default 0 check (discount_percent between 0 and 90);
update public.invoices set list_price_paise = amount_paise;
alter table public.invoices
  alter column list_price_paise set not null,
  add constraint invoices_discount_lowers_price check (amount_paise <= list_price_paise);

alter table public.events drop constraint events_kind_check;
alter table public.events add constraint events_kind_check check (kind in (
  'client_added', 'details_changed', 'link_made', 'client_says_paid', 'marked_paid', 'link_cancelled', 'paused',
  'resumed', 'cancelled', 'reopened', 'key_made', 'dates_changed', 'offer_given', 'offer_ended'
));

-- A price after the offer, rounded down to a whole rupee. offerPrice in src/lib/billing.ts does the same sum.
create or replace function public.offer_price(p_price integer, p_percent integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_percent = 0 then p_price
    else greatest(100, (p_price::bigint * (100 - p_percent) / 10000) * 100)::integer
  end
$$;

revoke execute on function public.offer_price(integer, integer) from public, anon;
grant execute on function public.offer_price(integer, integer) to authenticated;

/*
 * Gives a client a place in the offer only while one is free. The settings row is locked first, so two people adding
 * clients at the same moment can't both take the last place. Security definer because only the owner may lock it.
 */
create or replace function public.client_offer_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_places integer;
begin
  if new.cancelled_at is not null then
    new.offer := false;
    return new;
  end if;
  if not new.offer then return new; end if;
  if tg_op = 'UPDATE' then
    if old.offer then return new; end if;
  end if;
  select s.offer_places into v_places from public.settings s where s.id for update;
  if (select count(*) from public.clients c where c.offer and c.id <> new.id) >= v_places then
    raise exception 'client_offer_place: no places left';
  end if;
  return new;
end;
$$;

create trigger clients_offer_place before insert or update on public.clients
  for each row execute function public.client_offer_place();

-- Giving or ending the offer shows in the client's activity, also when cancelling ends it.
create or replace function public.client_offer_log()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.events (client_id, actor, kind, detail)
  select new.id, auth.uid(), case when new.offer then 'offer_given' else 'offer_ended' end,
         case when new.offer then s.offer_percent || '% off' else '' end
    from public.settings s where s.id;
  return null;
end;
$$;

create trigger clients_offer_log after update on public.clients
  for each row when (old.offer is distinct from new.offer) execute function public.client_offer_log();

revoke execute on function public.client_offer_place() from public, anon, authenticated;
revoke execute on function public.client_offer_log() from public, anon, authenticated;

create or replace view public.client_overview with (security_invoker = true) as
select
  c.id, c.name, c.contact_name, c.phone, c.email, c.site_url, c.cycle, c.free_until, c.paid_until, c.paused,
  c.cancelled_at, c.licence_checked_at, c.notes, c.created_at, c.licence_hash is not null as has_licence,
  greatest(c.free_until, c.paid_until) as covered_until,
  public.subscription_status(
    c.free_until, c.paid_until, c.paused, c.cancelled_at, s.grace_days, s.reminder_days, public.business_today()
  ) as status,
  (select max(i.paid_at) from public.invoices i where i.client_id = c.id and i.status = 'paid') as last_paid_at,
  c.offer
from public.clients c
cross join public.settings s;

-- A payment link for the client's next period at the current price, less the offer when they have it.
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
  v_percent integer;
  v_period record;
  v_id uuid;
begin
  select * into v_client from public.clients where id = p_client;
  if not found then raise exception 'create_invoice: client not found'; end if;
  if v_client.cancelled_at is not null then raise exception 'create_invoice: client cancelled'; end if;
  select case when v_client.cycle = 'yearly' then s.yearly_price_paise else s.monthly_price_paise end,
         case when v_client.offer then s.offer_percent else 0 end
    into v_price, v_percent from public.settings s where s.id;
  if v_price is null then raise exception 'create_invoice: no price for this cycle'; end if;
  select * into v_period from public.next_period(p_client, v_client.cycle);
  insert into public.invoices
    (client_id, cycle, period_start, period_end, amount_paise, list_price_paise, discount_percent)
  values (p_client, v_client.cycle, v_period.period_start, v_period.period_end,
          public.offer_price(v_price, v_percent), v_price, v_percent)
  returning id into v_id;
  insert into public.events (client_id, invoice_id, actor, kind) values (p_client, v_id, auth.uid(), 'link_made');
  return v_id;
end;
$$;

-- What a pay page shows, only with the invoice's own key.
create or replace function public.invoice_for_payment(p_invoice uuid, p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'number', i.number, 'status', i.status, 'amount_paise', i.amount_paise,
    'list_price_paise', i.list_price_paise, 'discount_percent', i.discount_percent, 'cycle', i.cycle,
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
