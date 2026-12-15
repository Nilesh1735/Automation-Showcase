-- Cafes: choices on a dish (size, milk, extras), and pickup points where guests order at the counter and collect.

-- Choices are a list of groups, each with options and the price an option adds:
-- [{"name": "Size", "pick": "one", "required": true, "options": [{"name": "Large", "price_paise": 4000}]}]
create or replace function public.menu_choices_valid(choices jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(choices) is distinct from 'array' or jsonb_array_length(choices) > 6 then false
    else not exists (
      select 1
      from jsonb_array_elements(choices) as grp(value)
      where case
        when jsonb_typeof(grp.value) is distinct from 'object'
          or jsonb_typeof(grp.value -> 'name') is distinct from 'string'
          or jsonb_typeof(grp.value -> 'required') is distinct from 'boolean'
          or jsonb_typeof(grp.value -> 'options') is distinct from 'array' then true
        when char_length(grp.value ->> 'name') not between 1 and 40
          or (grp.value ->> 'pick') is distinct from 'one' and (grp.value ->> 'pick') is distinct from 'any'
          or jsonb_array_length(grp.value -> 'options') not between 1 and 12 then true
        else exists (
          select 1
          from jsonb_array_elements(grp.value -> 'options') as opt(value)
          where case
            when jsonb_typeof(opt.value) is distinct from 'object'
              or jsonb_typeof(opt.value -> 'name') is distinct from 'string'
              or jsonb_typeof(opt.value -> 'price_paise') is distinct from 'number' then true
            else char_length(opt.value ->> 'name') not between 1 and 40
              or (opt.value ->> 'price_paise')::numeric not between 0 and 1000000
              or (opt.value ->> 'price_paise')::numeric <> trunc((opt.value ->> 'price_paise')::numeric)
          end
        ) or (
          select count(distinct lower(opt.value ->> 'name'))
          from jsonb_array_elements(grp.value -> 'options') as opt(value)
        ) <> jsonb_array_length(grp.value -> 'options')
      end
    ) and (
      select count(distinct lower(grp.value ->> 'name')) from jsonb_array_elements(choices) as grp(value)
    ) = jsonb_array_length(choices)
  end;
$$;

alter table public.menu_items
  add column choices jsonb not null default '[]'::jsonb
  constraint menu_items_choices_check check (public.menu_choices_valid(choices));

-- What the guest chose, as the kitchen reads it ("Large, Oat milk"). The unit price already includes the choices.
alter table public.order_items
  add column choices text not null default '' check (char_length(choices) <= 300);

alter table public.dining_tables add column pickup boolean not null default false;
alter table public.orders add column pickup boolean not null default false;

create or replace function public.guard_menu_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_manager() then
    if (new.category_id, new.name, new.description, new.price_paise, new.veg, new.position, new.image_url, new.choices)
       is distinct from
       (old.category_id, old.name, old.description, old.price_paise, old.veg, old.position, old.image_url, old.choices)
    then
      raise exception 'Kitchen staff can only mark a dish available or sold out';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.guard_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_manager() then
    if (new.table_id, new.table_label, new.pickup, new.guest_id, new.guest_name, new.note, new.offer_text,
        new.payment_method, new.subtotal_paise, new.discount_paise, new.tax_paise, new.total_paise,
        new.razorpay_order_id, new.razorpay_payment_id, new.created_at)
       is distinct from
       (old.table_id, old.table_label, old.pickup, old.guest_id, old.guest_name, old.note, old.offer_text,
        old.payment_method, old.subtotal_paise, old.discount_paise, old.tax_paise, old.total_paise,
        old.razorpay_order_id, old.razorpay_payment_id, old.created_at) then
      raise exception 'Kitchen staff can only change an order''s status or mark it paid';
    end if;
    if new.payment_status is distinct from old.payment_status
       and not (old.payment_method = 'counter' and old.payment_status = 'unpaid' and new.payment_status = 'paid') then
      raise exception 'Kitchen staff can only mark an unpaid counter order paid';
    end if;
  end if;
  return new;
end;
$$;
