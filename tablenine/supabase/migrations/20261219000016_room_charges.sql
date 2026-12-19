-- Room charges. The front desk enters the room price per night at check-in (the default comes from settings), and
-- checkout puts the nights stayed on the bill beside the food. On a bill, subtotal, discount and tax stay food only;
-- room_charge_paise and room_tax_paise are the stay, and total_paise is both together. A price of 0 leaves the room
-- off the bill, for a hotel that bills rooms in another system.

alter table public.settings
  add column room_rate_paise integer not null default 100000
    constraint settings_room_rate_check check (room_rate_paise between 0 and 10000000),
  add column room_tax_percent numeric(5, 2) not null default 5
    constraint settings_room_tax_check check (room_tax_percent between 0 and 50);

alter table public.stays
  add column room_rate_paise integer not null default 0
    constraint stays_room_rate_check check (room_rate_paise between 0 and 10000000);

-- Guests already checked in are charged the default price.
update public.stays s
   set room_rate_paise = (select st.room_rate_paise from public.settings st where st.id)
 where s.closed_at is null;

alter table public.invoices
  add column room_nights integer check (room_nights is null or room_nights between 1 and 365),
  add column room_rate_paise integer check (room_rate_paise is null or room_rate_paise between 1 and 10000000),
  add column room_charge_paise integer not null default 0 check (room_charge_paise >= 0),
  add column room_tax_percent numeric(5, 2) check (room_tax_percent is null or room_tax_percent between 0 and 50),
  add column room_tax_paise integer not null default 0 check (room_tax_paise >= 0),
  add constraint invoices_room_charge_check check (
    (room_nights is null) = (room_rate_paise is null)
    and room_charge_paise::bigint = coalesce(room_nights::bigint * room_rate_paise, 0)
    and (room_nights is not null or room_tax_paise = 0)
  );

-- Nights between check-in and a moment, by India calendar dates, at least one. Checking in on the 19th and out on
-- the 21st is two nights, whatever the hour.
create function public.stay_nights(p_opened timestamptz, p_at timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select greatest(1, (p_at at time zone 'Asia/Kolkata')::date - (p_opened at time zone 'Asia/Kolkata')::date);
$$;

drop function public.open_stay(uuid, text, text, uuid);

create function public.open_stay(p_table uuid, p_guest text, p_phone text, p_by uuid, p_rate integer default null)
returns table (stay_id uuid, pin text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_stay uuid;
  v_rate integer := p_rate;
  v_pin text := public.new_pin();
begin
  if v_rate is null then
    select s.room_rate_paise into v_rate from public.settings s where s.id;
  end if;
  if v_rate is null or v_rate < 0 or v_rate > 10000000 then
    raise exception 'Enter a room price from 0 to 1,00,000 rupees';
  end if;
  select t.label into v_label from public.dining_tables t where t.id = p_table and t.room and t.active for update;
  if v_label is null then
    raise exception 'That room isn''t set up';
  end if;
  if exists (select 1 from public.stays s where s.table_id = p_table and s.closed_at is null) then
    raise exception 'This room is already checked in';
  end if;
  insert into public.stays (table_id, room_label, guest_name, guest_phone, opened_by, room_rate_paise)
  values (p_table, v_label, p_guest, coalesce(p_phone, ''), p_by, v_rate)
  returning id into v_stay;
  insert into public.stay_pins (stay_id, pin) values (v_stay, v_pin);
  return query select v_stay, v_pin;
end;
$$;

drop function public.close_stay(uuid, text, integer, uuid);

-- Checkout. Nights and price default to the stay's own (nights counted to now); the app lets only a manager pass
-- others. A discount comes off the food, before tax.
create function public.close_stay(
  p_stay uuid,
  p_paid_via text,
  p_discount integer,
  p_by uuid,
  p_nights integer default null,
  p_rate integer default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_guest text;
  v_opened timestamptz;
  v_stay_rate integer;
  v_nights integer;
  v_room_rate integer;
  v_room_charge bigint;
  v_room_tax_percent numeric;
  v_room_tax bigint := 0;
  v_count integer;
  v_rates integer;
  v_rate numeric;
  v_subtotal integer;
  v_order_discount integer;
  v_tax integer;
  v_taxable integer := 0;
  v_total bigint;
  v_invoice uuid;
begin
  if p_paid_via is null or p_paid_via not in ('cash', 'card', 'upi') then
    raise exception 'Choose how the bill was paid';
  end if;
  if p_discount is null or p_discount < 0 then
    raise exception 'The discount can''t be negative';
  end if;
  if p_nights is not null and (p_nights < 1 or p_nights > 365) then
    raise exception 'Enter the nights stayed, from 1 to 365';
  end if;
  if p_rate is not null and (p_rate < 0 or p_rate > 10000000) then
    raise exception 'Enter a room price from 0 to 1,00,000 rupees';
  end if;

  select s.room_label, s.guest_name, s.opened_at, s.room_rate_paise
    into v_label, v_guest, v_opened, v_stay_rate
    from public.stays s where s.id = p_stay and s.closed_at is null for update;
  if v_label is null then
    raise exception 'This stay is already checked out';
  end if;

  v_nights := coalesce(p_nights, public.stay_nights(v_opened, now()));
  v_room_rate := coalesce(p_rate, v_stay_rate);
  v_room_charge := v_nights::bigint * v_room_rate;
  if v_room_charge > 0 then
    select s.room_tax_percent into v_room_tax_percent from public.settings s where s.id;
    v_room_tax_percent := coalesce(v_room_tax_percent, 0);
    v_room_tax := round(v_room_charge * v_room_tax_percent / 100);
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
      raise exception 'The discount is more than the food bill';
    end if;
    if p_discount > 0 then
      if v_rates <> 1 or v_rate is null then
        raise exception 'The tax rate changed during this stay, so a discount can''t be shared across its orders';
      end if;
      v_tax := round((v_taxable - p_discount) * v_rate / 100);
    end if;
  elsif p_discount > 0 then
    raise exception 'There is no food on this bill to discount';
  end if;

  if v_count > 0 or v_room_charge > 0 then
    v_total := v_taxable - p_discount + v_tax + v_room_charge + v_room_tax;
    if v_total > 2000000000 then
      raise exception 'This bill is too large for one invoice';
    end if;
    v_invoice := public.create_invoice(
      'stay', p_stay, v_label, true, v_guest, v_subtotal, v_order_discount + p_discount, v_tax,
      case when v_count > 0 and v_rates = 1 then v_rate end, v_total::integer, p_paid_via, p_by
    );
    if v_room_charge > 0 then
      update public.invoices i
         set room_nights = v_nights, room_rate_paise = v_room_rate, room_charge_paise = v_room_charge::integer,
             room_tax_percent = v_room_tax_percent, room_tax_paise = v_room_tax::integer
       where i.id = v_invoice;
    end if;
  end if;

  if v_count > 0 then
    update public.orders o
       set invoice_id = v_invoice, payment_status = 'paid', paid_via = p_paid_via
     where o.stay_id = p_stay and o.payment_method::text = 'room' and o.status <> 'cancelled'
       and o.payment_status <> 'paid';
  end if;

  update public.stays s set closed_at = now(), closed_by = p_by, invoice_id = v_invoice where s.id = p_stay;
  delete from public.stay_pins p where p.stay_id = p_stay;
  return v_invoice;
end;
$$;

revoke execute on function public.stay_nights(timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.open_stay(uuid, text, text, uuid, integer) from public, anon, authenticated;
revoke execute on function public.close_stay(uuid, text, integer, uuid, integer, integer)
  from public, anon, authenticated;

grant execute on function public.open_stay(uuid, text, text, uuid, integer) to service_role;
grant execute on function public.close_stay(uuid, text, integer, uuid, integer, integer) to service_role;

notify pgrst, 'reload schema';
