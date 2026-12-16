-- UPI payments by QR code beside Razorpay: the guest scans the restaurant's own UPI QR, taps "I've paid", and staff
-- confirm it in their UPI app before marking the order paid. Adds the restaurant's UPI ID, payee name and GSTIN.

-- A new enum value can't be used in the transaction that adds it, so nothing below writes the literal as an enum.
alter type public.payment_method add value if not exists 'upi';

alter table public.settings
  add column pay_upi boolean not null default false,
  add column upi_id text
    constraint settings_upi_id_check check (
      upi_id is null
      or (char_length(upi_id) <= 100 and upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,49}$')
    ),
  add column upi_name text not null default ''
    constraint settings_upi_name_check check (char_length(upi_name) <= 60),
  add column gstin text
    constraint settings_gstin_check check (
      gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
    ),
  add constraint settings_pay_upi_needs_id check (not pay_upi or upi_id is not null);

-- Kitchen staff may mark an unpaid counter order paid (as before), and a UPI order paid once they see the money,
-- whether or not the guest has said they paid. Everything else stays locked. The guest's "I've paid" runs on the
-- server with the secret key after checking the order's access key, so it never meets this check.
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
       and not (
         new.payment_status = 'paid'
         and (
           (old.payment_method::text = 'counter' and old.payment_status = 'unpaid')
           or (old.payment_method::text = 'upi' and old.payment_status in ('unpaid', 'pending'))
         )
       ) then
      raise exception 'Kitchen staff can only mark an unpaid counter or UPI order paid';
    end if;
  end if;
  return new;
end;
$$;
