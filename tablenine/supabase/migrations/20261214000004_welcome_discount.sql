-- The welcome offer can take a percentage off a new guest's first order. 0 keeps it a text-only offer.

alter table public.settings
  add column welcome_discount_percent integer not null default 10 check (welcome_discount_percent between 0 and 50);

alter table public.settings alter column welcome_offer set default '10% off your first order';

alter table public.orders
  add column discount_paise integer not null default 0
  check (discount_paise >= 0 and discount_paise <= subtotal_paise);

create or replace function public.guard_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_manager() then
    if (new.table_id, new.table_label, new.guest_id, new.guest_name, new.note, new.offer_text, new.payment_method,
        new.subtotal_paise, new.discount_paise, new.tax_paise, new.total_paise, new.razorpay_order_id,
        new.razorpay_payment_id, new.created_at)
       is distinct from
       (old.table_id, old.table_label, old.guest_id, old.guest_name, old.note, old.offer_text, old.payment_method,
        old.subtotal_paise, old.discount_paise, old.tax_paise, old.total_paise, old.razorpay_order_id,
        old.razorpay_payment_id, old.created_at) then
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
