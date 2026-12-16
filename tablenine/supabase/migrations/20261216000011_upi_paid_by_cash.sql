-- A guest who chose UPI may pay cash at the counter instead. Staff, kitchen included, may then mark the order paid
-- as a counter payment, so the bill reads "Paid at the counter" rather than "Paid by UPI". Switching UPI to counter is
-- the only payment-method change kitchen staff may make, and only together with marking an unpaid order paid.
create or replace function public.guard_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cash_for_upi boolean;
begin
  if auth.uid() is not null and not public.is_manager() then
    cash_for_upi := old.payment_method::text = 'upi'
      and new.payment_method::text = 'counter'
      and old.payment_status in ('unpaid', 'pending')
      and new.payment_status = 'paid';
    if new.payment_method is distinct from old.payment_method and not cash_for_upi then
      raise exception 'Kitchen staff can only change an order''s status or mark it paid';
    end if;
    if (new.table_id, new.table_label, new.pickup, new.guest_id, new.guest_name, new.note, new.offer_text,
        new.subtotal_paise, new.discount_paise, new.tax_paise, new.total_paise,
        new.razorpay_order_id, new.razorpay_payment_id, new.created_at)
       is distinct from
       (old.table_id, old.table_label, old.pickup, old.guest_id, old.guest_name, old.note, old.offer_text,
        old.subtotal_paise, old.discount_paise, old.tax_paise, old.total_paise,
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
