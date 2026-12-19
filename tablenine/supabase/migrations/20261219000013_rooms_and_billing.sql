-- Hotels, staff orders and bills.
--
-- Rooms are places like tables. The front desk checks a guest in (a stay) and gives them a 4-digit PIN; a guest who
-- types it can add room orders to the stay and pay for them all at checkout. Paid orders get GST invoice numbers in
-- one series per financial year, and staff can put several of a table's orders on one bill.
--
-- Every write here goes through the app's server (secret key) after it checks the staff member's role; the functions
-- below are callable only with the secret key, and staff sign-ins can only read what their role needs.

-- 1. Roles ---------------------------------------------------------------------------------------------------------

-- Owner, manager and front desk: who may see stays and bills. Kitchen staff see orders only.
create or replace function public.is_front_desk()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff where user_id = auth.uid() and role::text in ('owner', 'manager', 'cashier')
  )
$$;

revoke execute on function public.is_front_desk() from public, anon;
grant execute on function public.is_front_desk() to authenticated;

-- 2. Rooms and settings --------------------------------------------------------------------------------------------

alter table public.dining_tables
  add column room boolean not null default false,
  add constraint dining_tables_room_or_pickup check (not (room and pickup));

alter table public.settings
  add column pay_at_checkout boolean not null default true,
  add column invoice_prefix text not null default 'INV'
    constraint settings_invoice_prefix_check check (invoice_prefix ~ '^[A-Z0-9]{1,4}$');

-- 3. Stays ---------------------------------------------------------------------------------------------------------

create table public.stays (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.dining_tables (id) on delete restrict,
  room_label text not null check (char_length(room_label) between 1 and 30),
  guest_name text not null check (char_length(guest_name) between 1 and 60),
  guest_phone text not null default '' check (guest_phone ~ '^(\+?[0-9]{7,15})?$'),
  opened_at timestamptz not null default now(),
  opened_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  closed_by uuid references auth.users (id) on delete set null,
  invoice_id uuid
);

-- One open stay per room, so a room's orders can only ever go on the current guest's bill.
create unique index stays_one_open_per_room on public.stays (table_id) where closed_at is null;
create index stays_opened_idx on public.stays (opened_at desc);

-- The PIN the front desk gives the guest. Server only, like order_access: staff see it through the app.
create table public.stay_pins (
  stay_id uuid primary key references public.stays (id) on delete cascade,
  pin text not null check (pin ~ '^[0-9]{4}$'),
  wrong_tries integer not null default 0 check (wrong_tries between 0 and 5),
  -- Goes up with each new PIN, so the room bill stops trusting phones that checked an older one.
  generation integer not null default 1 check (generation > 0),
  created_at timestamptz not null default now()
);

-- 4. Invoices ------------------------------------------------------------------------------------------------------

-- One invoice per bill: a single paid order, several orders from one table, or a stay's room orders at checkout.
-- Totals are copied in when the bill is made, so a later menu or tax change never alters an issued invoice.
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique check (char_length(number) <= 20 and number ~ '^[A-Z0-9/-]+$'),
  fy text not null check (fy ~ '^[0-9]{2}-[0-9]{2}$'),
  kind text not null check (kind in ('order', 'table', 'stay')),
  stay_id uuid references public.stays (id) on delete set null,
  place_label text not null default '' check (char_length(place_label) <= 40),
  room boolean not null default false,
  guest_name text not null default '' check (char_length(guest_name) <= 60),
  subtotal_paise integer not null check (subtotal_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  tax_paise integer not null default 0 check (tax_paise >= 0),
  tax_percent numeric(5, 2),
  total_paise integer not null check (total_paise >= 0),
  paid_via text not null check (paid_via in ('cash', 'card', 'upi', 'online')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null,
  void_reason text not null default '' check (char_length(void_reason) <= 200),
  -- A manager may correct how a bill was paid; the first recorded way, and who changed it last, stay on the bill.
  paid_via_was text check (paid_via_was is null or paid_via_was in ('cash', 'card', 'upi')),
  paid_via_changed_at timestamptz,
  paid_via_changed_by uuid references auth.users (id) on delete set null
);

create index invoices_created_idx on public.invoices (created_at desc);
create index invoices_stay_idx on public.invoices (stay_id) where stay_id is not null;

alter table public.stays
  add constraint stays_invoice_fk foreign key (invoice_id) references public.invoices (id) on delete set null;

-- The last number used in each financial year. One row per year, locked while a number is taken, so numbers never
-- repeat and, because a failed bill rolls its number back, never skip.
create table public.invoice_counters (
  fy text primary key check (fy ~ '^[0-9]{2}-[0-9]{2}$'),
  last integer not null check (last >= 0)
);

-- The token in a bill link the front desk can share with a guest. Server only.
create table public.invoice_access (
  invoice_id uuid primary key references public.invoices (id) on delete cascade,
  token text not null default encode(extensions.gen_random_bytes(16), 'hex')
);

-- 5. Order columns -------------------------------------------------------------------------------------------------

alter table public.orders
  add column room boolean not null default false,
  add column stay_id uuid references public.stays (id) on delete restrict,
  add column source text not null default 'guest' check (source in ('guest', 'staff')),
  add column created_by uuid references auth.users (id) on delete set null,
  add column tax_percent numeric(5, 2) check (tax_percent is null or tax_percent between 0 and 50),
  add column paid_via text check (paid_via is null or paid_via in ('cash', 'card', 'upi', 'online')),
  add column invoice_id uuid references public.invoices (id) on delete set null,
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references auth.users (id) on delete set null,
  add constraint orders_room_needs_stay check (payment_method::text <> 'room' or stay_id is not null);

create index orders_stay_idx on public.orders (stay_id) where stay_id is not null;
create index orders_invoice_idx on public.orders (invoice_id) where invoice_id is not null;

-- 6. Helpers -------------------------------------------------------------------------------------------------------

-- The Indian financial year (April to March, India time) a moment falls in, as "26-27".
create or replace function public.invoice_fy(at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when extract(month from (at at time zone 'Asia/Kolkata')) >= 4
      then to_char(at at time zone 'Asia/Kolkata', 'YY') || '-'
        || to_char((at at time zone 'Asia/Kolkata') + interval '1 year', 'YY')
    else to_char((at at time zone 'Asia/Kolkata') - interval '1 year', 'YY') || '-'
        || to_char(at at time zone 'Asia/Kolkata', 'YY')
  end
$$;

-- Makes an invoice with the next number in this financial year, like INV/26-27/00001, and its share token.
create or replace function public.create_invoice(
  p_kind text,
  p_stay uuid,
  p_place text,
  p_room boolean,
  p_guest text,
  p_subtotal integer,
  p_discount integer,
  p_tax integer,
  p_tax_percent numeric,
  p_total integer,
  p_paid_via text,
  p_by uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fy text := public.invoice_fy(now());
  v_seq integer;
  v_prefix text;
  v_invoice uuid;
begin
  insert into public.invoice_counters as c (fy, last)
  values (v_fy, 1)
  on conflict (fy) do update set last = c.last + 1
  returning c.last into v_seq;

  select s.invoice_prefix into v_prefix from public.settings s where s.id;

  insert into public.invoices (
    number, fy, kind, stay_id, place_label, room, guest_name, subtotal_paise, discount_paise, tax_paise, tax_percent,
    total_paise, paid_via, created_by
  )
  values (
    coalesce(v_prefix, 'INV') || '/' || v_fy || '/'
      || case when v_seq < 100000 then lpad(v_seq::text, 5, '0') else v_seq::text end, v_fy, p_kind, p_stay,
    left(coalesce(p_place, ''), 40), coalesce(p_room, false), left(coalesce(p_guest, ''), 60), p_subtotal,
    p_discount, p_tax, p_tax_percent, p_total, p_paid_via, p_by
  )
  returning id into v_invoice;

  insert into public.invoice_access (invoice_id) values (v_invoice);
  return v_invoice;
end;
$$;

-- A random 4-digit PIN from the database's random bytes.
create or replace function public.new_pin()
returns text
language sql
volatile
set search_path = ''
as $$
  select lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 10000)::text, 4, '0')
$$;

-- 7. Order triggers ------------------------------------------------------------------------------------------------

-- On a new order: the room flag comes from the place, never from the request; the tax rate is kept with the order;
-- and a room order must belong to the room's open stay. The stay row is locked for share, so an order placed while
-- the guest checks out waits for checkout to finish and is then refused instead of landing on a closed stay.
create or replace function public.order_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open boolean;
begin
  if new.table_id is not null then
    select t.room into new.room from public.dining_tables t where t.id = new.table_id;
    new.room := coalesce(new.room, false);
  else
    new.room := false;
  end if;
  if new.tax_percent is null then
    select s.tax_percent into new.tax_percent from public.settings s where s.id;
  end if;
  if new.stay_id is not null then
    select true into v_open
      from public.stays st
     where st.id = new.stay_id and st.closed_at is null and st.table_id is not distinct from new.table_id
       for share;
    if v_open is null then
      raise exception 'This room is not checked in';
    end if;
  end if;
  if new.payment_method::text = 'room' and not new.room then
    raise exception 'Only room orders can be paid at checkout';
  end if;
  return new;
end;
$$;

create trigger orders_before_insert before insert on public.orders
  for each row execute function public.order_before_insert();

-- When an order becomes paid on its own (counter, UPI or Razorpay), it gets its own invoice and a record of how it
-- was paid. Orders settled together already carry their invoice. A room order can't be paid on its own: only
-- checkout settles it. Named to run after orders_guard, which checks what the signed-in staff member sent.
create or replace function public.order_paid_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' then
    if new.paid_via is null then
      new.paid_via := case new.payment_method::text
        when 'online' then case when auth.uid() is null then 'online' else 'cash' end
        when 'upi' then 'upi'
        else 'cash'
      end;
    end if;
    if new.invoice_id is null then
      if new.payment_method::text = 'room' then
        raise exception 'Room orders are paid at checkout';
      end if;
      new.invoice_id := public.create_invoice(
        'order', null, new.table_label, new.room, new.guest_name, new.subtotal_paise, new.discount_paise,
        new.tax_paise, new.tax_percent, new.total_paise, new.paid_via, auth.uid()
      );
    end if;
  end if;
  return new;
end;
$$;

create trigger orders_invoice before update on public.orders
  for each row execute function public.order_paid_invoice();

-- Kitchen and front desk staff may move an order along, cancel one that isn't served, paid or billed yet, and mark an
-- unpaid counter or UPI order paid, saying how (cash, card or UPI); a UPI order paid in cash may switch to a counter
-- payment. Everything else, including every column added for rooms and bills, stays locked. Bringing back a cancelled
-- order, or cancelling a served or paid one, is for owners and managers, because it changes what the guest pays.
create or replace function public.guard_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cash_for_upi boolean;
  marking_paid boolean;
begin
  marking_paid := new.payment_status = 'paid' and old.payment_status is distinct from 'paid';
  -- Bills, rooms and stays change only through the server and its functions, for owners and managers too.
  if auth.uid() is not null then
    if (new.room, new.stay_id, new.source, new.created_by, new.tax_percent, new.invoice_id, new.cancelled_at,
        new.cancelled_by)
       is distinct from (old.room, old.stay_id, old.source, old.created_by, old.tax_percent, old.invoice_id,
        old.cancelled_at, old.cancelled_by)
       or (new.payment_method::text = 'room') is distinct from (old.payment_method::text = 'room')
       or (new.paid_via is distinct from old.paid_via and not marking_paid) then
      raise exception 'Bills and room orders can only be changed from the billing and rooms screens';
    end if;
    if marking_paid and new.paid_via is not null and new.paid_via not in ('cash', 'card', 'upi') then
      raise exception 'Staff can record cash, card or UPI';
    end if;
    if marking_paid and new.status = 'cancelled' then
      raise exception 'A cancelled order can''t be marked paid';
    end if;
    -- What was ordered, where and for how much is fixed once placed. Discounts go through settling or checkout.
    if (new.table_id, new.table_label, new.pickup, new.number, new.guest_id, new.offer_text, new.subtotal_paise,
        new.discount_paise, new.tax_paise, new.total_paise, new.razorpay_order_id, new.razorpay_payment_id,
        new.created_at)
       is distinct from
       (old.table_id, old.table_label, old.pickup, old.number, old.guest_id, old.offer_text, old.subtotal_paise,
        old.discount_paise, old.tax_paise, old.total_paise, old.razorpay_order_id, old.razorpay_payment_id,
        old.created_at) then
      raise exception 'An order''s place and amounts can''t be changed. Give discounts when settling the bill';
    end if;
  end if;
  if auth.uid() is not null and not public.is_manager() then
    cash_for_upi := old.payment_method::text = 'upi'
      and new.payment_method::text = 'counter'
      and old.payment_status in ('unpaid', 'pending')
      and new.payment_status = 'paid';
    if new.payment_method is distinct from old.payment_method and not cash_for_upi then
      raise exception 'Kitchen staff can only change an order''s status or mark it paid';
    end if;
    if new.paid_via is distinct from old.paid_via and not marking_paid then
      raise exception 'Kitchen staff can only change an order''s status or mark it paid';
    end if;
    if (new.table_id, new.table_label, new.pickup, new.room, new.stay_id, new.source, new.created_by, new.guest_id,
        new.guest_name, new.note, new.offer_text, new.subtotal_paise, new.discount_paise, new.tax_paise,
        new.tax_percent, new.total_paise, new.invoice_id, new.razorpay_order_id, new.razorpay_payment_id,
        new.created_at)
       is distinct from
       (old.table_id, old.table_label, old.pickup, old.room, old.stay_id, old.source, old.created_by, old.guest_id,
        old.guest_name, old.note, old.offer_text, old.subtotal_paise, old.discount_paise, old.tax_paise,
        old.tax_percent, old.total_paise, old.invoice_id, old.razorpay_order_id, old.razorpay_payment_id,
        old.created_at) then
      raise exception 'Kitchen staff can only change an order''s status or mark it paid';
    end if;
    if new.payment_status is distinct from old.payment_status
       and not (
         new.payment_status = 'paid'
         and (
           (old.payment_method::text = 'counter' and old.payment_status = 'unpaid')
           or (old.payment_method::text = 'upi' and old.payment_status in ('unpaid', 'pending'))
         )
       ) then
      raise exception 'Kitchen staff can only mark an unpaid counter or UPI order paid';
    end if;
    if new.status is distinct from old.status then
      if old.status = 'cancelled' then
        raise exception 'Only a manager can bring back a cancelled order';
      end if;
      if old.status = 'served' then
        raise exception 'Only a manager can change an order that is served';
      end if;
      if new.status = 'cancelled'
         and (old.status = 'served' or old.payment_status in ('paid', 'refunded') or old.invoice_id is not null) then
        raise exception 'Only a manager can cancel an order that is served or paid';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Who cancelled an order, and when. Runs after orders_guard (alphabetical), which refuses these columns from staff.
create or replace function public.order_cancel_audit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    new.cancelled_at := now();
    new.cancelled_by := auth.uid();
  elsif new.status is distinct from 'cancelled' and old.status = 'cancelled' then
    new.cancelled_at := null;
    new.cancelled_by := null;
  end if;
  return new;
end;
$$;

create trigger orders_status_audit before update of status on public.orders
  for each row execute function public.order_cancel_audit();

-- 8. Settling bills ------------------------------------------------------------------------------------------------

-- Puts unpaid orders from one place on one invoice and marks them paid. A discount (in paise, before tax) is the
-- caller's to allow: the app lets only owners and managers give one. Room orders are settled at checkout instead,
-- and an online payment still in progress can't be settled in case it goes through.
create or replace function public.settle_orders(p_ids uuid[], p_paid_via text, p_discount integer, p_by uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_places integer;
  v_rates integer;
  v_rate numeric;
  v_subtotal integer;
  v_order_discount integer;
  v_tax integer;
  v_taxable integer;
  v_place text;
  v_room boolean;
  v_guest text;
  v_invoice uuid;
begin
  if p_paid_via is null or p_paid_via not in ('cash', 'card', 'upi') then
    raise exception 'Choose how the bill was paid';
  end if;
  if p_discount is null or p_discount < 0 then
    raise exception 'The discount can''t be negative';
  end if;
  if p_ids is null or cardinality(p_ids) not between 1 and 50
     or (select count(distinct x) from unnest(p_ids) as x) <> cardinality(p_ids) then
    raise exception 'Choose the orders to bill';
  end if;

  perform 1 from public.orders o where o.id = any (p_ids) order by o.id for update;

  select count(*), count(distinct coalesce(o.table_id::text, '') || '|' || o.table_label),
         count(distinct coalesce(o.tax_percent, -1)), max(o.tax_percent),
         sum(o.subtotal_paise), sum(o.discount_paise), sum(o.tax_paise),
         max(o.table_label), bool_or(o.room), max(o.guest_name)
    into v_count, v_places, v_rates, v_rate, v_subtotal, v_order_discount, v_tax, v_place, v_room, v_guest
    from public.orders o
   where o.id = any (p_ids);

  if v_count <> cardinality(p_ids) then
    raise exception 'Some of these orders no longer exist';
  end if;
  if v_places <> 1 then
    raise exception 'Only orders from one place can go on one bill';
  end if;
  if exists (
    select 1 from public.orders o
     where o.id = any (p_ids)
       and (
         o.status = 'cancelled'
         or o.invoice_id is not null
         or o.payment_status not in ('unpaid', 'pending', 'failed')
         or o.payment_method::text = 'room'
         or (o.payment_method::text = 'online' and o.payment_status <> 'failed')
       )
  ) then
    raise exception 'Some of these orders are already paid, cancelled, on a room bill or paying online';
  end if;

  v_taxable := v_subtotal - v_order_discount;
  if p_discount > v_taxable then
    raise exception 'The discount is more than the bill';
  end if;
  if p_discount > 0 then
    if v_rates <> 1 or v_rate is null then
      raise exception 'The tax rate changed between these orders, so a discount can''t be shared across them';
    end if;
    v_tax := round((v_taxable - p_discount) * v_rate / 100);
  end if;

  v_invoice := public.create_invoice(
    case when v_count = 1 then 'order' else 'table' end, null, v_place, v_room, v_guest, v_subtotal,
    v_order_discount + p_discount, v_tax, case when v_rates = 1 then v_rate end,
    v_taxable - p_discount + v_tax, p_paid_via, p_by
  );

  update public.orders o
     set invoice_id = v_invoice, payment_status = 'paid', paid_via = p_paid_via
   where o.id = any (p_ids);

  return v_invoice;
end;
$$;

-- 9. Stays ---------------------------------------------------------------------------------------------------------

-- Checks a guest into a room and returns the stay and its PIN. A room has at most one open stay.
create or replace function public.open_stay(p_table uuid, p_guest text, p_phone text, p_by uuid)
returns table (stay_id uuid, pin text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_stay uuid;
  v_pin text := public.new_pin();
begin
  select t.label into v_label from public.dining_tables t where t.id = p_table and t.room and t.active for update;
  if v_label is null then
    raise exception 'That room isn''t set up';
  end if;
  if exists (select 1 from public.stays s where s.table_id = p_table and s.closed_at is null) then
    raise exception 'This room is already checked in';
  end if;
  insert into public.stays (table_id, room_label, guest_name, guest_phone, opened_by)
  values (p_table, v_label, p_guest, coalesce(p_phone, ''), p_by)
  returning id into v_stay;
  insert into public.stay_pins (stay_id, pin) values (v_stay, v_pin);
  return query select v_stay, v_pin;
end;
$$;

-- A new PIN for an open stay, for a guest who forgot it or a PIN locked by wrong tries.
create or replace function public.reset_stay_pin(p_stay uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_pin text := public.new_pin();
begin
  if not exists (select 1 from public.stays s where s.id = p_stay and s.closed_at is null) then
    raise exception 'This stay is closed';
  end if;
  insert into public.stay_pins as p (stay_id, pin) values (p_stay, v_pin)
  on conflict (stay_id) do update
    set pin = excluded.pin, wrong_tries = 0, generation = p.generation + 1, created_at = now();
  return v_pin;
end;
$$;

-- One guess at a room's PIN, counted in the same statement so parallel guesses can't share a count. Five wrong tries
-- lock the PIN until the front desk makes a new one. Returns 'ok' with the stay, or 'wrong', 'locked' or 'none' (the
-- room isn't checked in). With 'ok' comes the PIN's generation, which the guest's proof carries.
create or replace function public.check_stay_pin(p_table uuid, p_guess text)
returns table (result text, stay_id uuid, generation integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_stay uuid;
  v_pin text;
  v_tries integer;
  v_generation integer;
begin
  select s.id into v_stay from public.stays s where s.table_id = p_table and s.closed_at is null;
  if v_stay is null then
    return query select 'none'::text, null::uuid, null::integer;
    return;
  end if;
  select p.pin, p.wrong_tries, p.generation into v_pin, v_tries, v_generation from public.stay_pins p where p.stay_id = v_stay for update;
  if v_pin is null or v_tries >= 5 then
    return query select 'locked'::text, null::uuid, null::integer;
    return;
  end if;
  if p_guess is not null and p_guess ~ '^[0-9]{4}$' and p_guess = v_pin then
    return query select 'ok'::text, v_stay, v_generation;
    return;
  end if;
  update public.stay_pins p set wrong_tries = p.wrong_tries + 1 where p.stay_id = v_stay returning p.wrong_tries
    into v_tries;
  return query select (case when v_tries >= 5 then 'locked' else 'wrong' end)::text, null::uuid, null::integer;
end;
$$;

-- Checkout: one invoice for the stay's unpaid room orders, those orders marked paid, and the stay closed with its PIN
-- deleted. A stay with nothing to pay just closes. Returns the invoice, or null.
create or replace function public.close_stay(p_stay uuid, p_paid_via text, p_discount integer, p_by uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_guest text;
  v_count integer;
  v_rates integer;
  v_rate numeric;
  v_subtotal integer;
  v_order_discount integer;
  v_tax integer;
  v_taxable integer;
  v_invoice uuid;
begin
  if p_paid_via is null or p_paid_via not in ('cash', 'card', 'upi') then
    raise exception 'Choose how the bill was paid';
  end if;
  if p_discount is null or p_discount < 0 then
    raise exception 'The discount can''t be negative';
  end if;

  select s.room_label, s.guest_name into v_label, v_guest
    from public.stays s where s.id = p_stay and s.closed_at is null for update;
  if v_label is null then
    raise exception 'This stay is already checked out';
  end if;

  perform 1 from public.orders o
   where o.stay_id = p_stay and o.payment_method::text = 'room' and o.status <> 'cancelled'
     and o.payment_status <> 'paid'
   order by o.id for update;

  select count(*), count(distinct coalesce(o.tax_percent, -1)), max(o.tax_percent),
         coalesce(sum(o.subtotal_paise), 0), coalesce(sum(o.discount_paise), 0), coalesce(sum(o.tax_paise), 0)
    into v_count, v_rates, v_rate, v_subtotal, v_order_discount, v_tax
    from public.orders o
   where o.stay_id = p_stay and o.payment_method::text = 'room' and o.status <> 'cancelled'
     and o.payment_status <> 'paid';

  if v_count > 0 then
    v_taxable := v_subtotal - v_order_discount;
    if p_discount > v_taxable then
      raise exception 'The discount is more than the bill';
    end if;
    if p_discount > 0 then
      if v_rates <> 1 or v_rate is null then
        raise exception 'The tax rate changed during this stay, so a discount can''t be shared across its orders';
      end if;
      v_tax := round((v_taxable - p_discount) * v_rate / 100);
    end if;
    v_invoice := public.create_invoice(
      'stay', p_stay, v_label, true, v_guest, v_subtotal, v_order_discount + p_discount, v_tax,
      case when v_rates = 1 then v_rate end, v_taxable - p_discount + v_tax, p_paid_via, p_by
    );
    update public.orders o
       set invoice_id = v_invoice, payment_status = 'paid', paid_via = p_paid_via
     where o.stay_id = p_stay and o.payment_method::text = 'room' and o.status <> 'cancelled'
       and o.payment_status <> 'paid';
  elsif p_discount > 0 then
    raise exception 'There is nothing on this room bill to discount';
  end if;

  update public.stays s set closed_at = now(), closed_by = p_by, invoice_id = v_invoice where s.id = p_stay;
  delete from public.stay_pins p where p.stay_id = p_stay;
  return v_invoice;
end;
$$;

-- A bill made in error is voided, not deleted, so the number series stays whole. Its orders stay paid: any refund is
-- made by hand. How it was paid can be corrected instead of voiding.
create or replace function public.void_invoice(p_invoice uuid, p_reason text, p_by uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 200 then
    raise exception 'Say why the bill is voided';
  end if;
  update public.invoices i
     set voided_at = now(), voided_by = p_by, void_reason = btrim(p_reason)
   where i.id = p_invoice and i.voided_at is null;
  if not found then
    raise exception 'That bill is already voided or doesn''t exist';
  end if;
end;
$$;

create or replace function public.set_invoice_paid_via(p_invoice uuid, p_paid_via text, p_by uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_was text;
begin
  if p_paid_via is null or p_paid_via not in ('cash', 'card', 'upi') then
    raise exception 'Choose how the bill was paid';
  end if;
  select i.paid_via into v_was from public.invoices i
   where i.id = p_invoice and i.voided_at is null and i.paid_via <> 'online'
   for update;
  if not found then
    raise exception 'That bill can''t be changed';
  end if;
  if v_was = p_paid_via then
    return;
  end if;
  update public.invoices i
     set paid_via = p_paid_via,
         paid_via_was = coalesce(i.paid_via_was, v_was),
         paid_via_changed_at = now(),
         paid_via_changed_by = p_by
   where i.id = p_invoice;
  update public.orders o set paid_via = p_paid_via where o.invoice_id = p_invoice;
end;
$$;

-- 10. Who may call what --------------------------------------------------------------------------------------------

revoke execute on function public.invoice_fy(timestamptz) from public, anon, authenticated;
revoke execute on function public.create_invoice(text, uuid, text, boolean, text, integer, integer, integer, numeric,
  integer, text, uuid) from public, anon, authenticated;
revoke execute on function public.new_pin() from public, anon, authenticated;
revoke execute on function public.order_before_insert() from public, anon, authenticated;
revoke execute on function public.order_paid_invoice() from public, anon, authenticated;
revoke execute on function public.settle_orders(uuid[], text, integer, uuid) from public, anon, authenticated;
revoke execute on function public.open_stay(uuid, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.reset_stay_pin(uuid) from public, anon, authenticated;
revoke execute on function public.check_stay_pin(uuid, text) from public, anon, authenticated;
revoke execute on function public.close_stay(uuid, text, integer, uuid) from public, anon, authenticated;
revoke execute on function public.void_invoice(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.set_invoice_paid_via(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.order_cancel_audit() from public, anon, authenticated;

grant execute on function public.invoice_fy(timestamptz) to service_role;
grant execute on function public.settle_orders(uuid[], text, integer, uuid) to service_role;
grant execute on function public.open_stay(uuid, text, text, uuid) to service_role;
grant execute on function public.reset_stay_pin(uuid) to service_role;
grant execute on function public.check_stay_pin(uuid, text) to service_role;
grant execute on function public.close_stay(uuid, text, integer, uuid) to service_role;
grant execute on function public.void_invoice(uuid, text, uuid) to service_role;
grant execute on function public.set_invoice_paid_via(uuid, text, uuid) to service_role;

-- 11. Row level security -------------------------------------------------------------------------------------------

alter table public.stays enable row level security;
alter table public.stay_pins enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_counters enable row level security;
alter table public.invoice_access enable row level security;

create policy "front desk read stays" on public.stays for select to authenticated using (public.is_front_desk());
create policy "front desk read invoices" on public.invoices for select to authenticated
  using (public.is_front_desk());

revoke all on table public.stays, public.stay_pins, public.invoices, public.invoice_counters, public.invoice_access
  from anon;
revoke all on table public.stay_pins, public.invoice_counters, public.invoice_access from authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.stays, public.invoices
  from authenticated;
