-- Only owners, managers and the front desk mark an order paid, change how it was paid, or cancel it. Kitchen staff
-- move orders along and print tickets. Payments and changes the server records itself (Razorpay, settling bills,
-- checkout) run without a signed-in user and are not affected.

create function public.guard_order_front_desk()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_front_desk() then
    return new;
  end if;
  if (new.payment_status, new.payment_method, new.paid_via)
     is distinct from (old.payment_status, old.payment_method, old.paid_via) then
    raise exception 'Only a manager or the front desk can mark an order paid';
  end if;
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    raise exception 'Only a manager or the front desk can cancel an order';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_order_front_desk() from public, anon, authenticated;

create trigger orders_front_desk_guard before update on public.orders
  for each row execute function public.guard_order_front_desk();
