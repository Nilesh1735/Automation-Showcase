-- Hotels and the front desk: room orders paid at checkout, and a front desk / cashier role for staff who take
-- orders and settle bills but don't change the menu, tables or settings.

-- A new enum value can't be used in the transaction that adds it, so the next migration is the first to use these.
alter type public.payment_method add value if not exists 'room';
alter type public.staff_role add value if not exists 'cashier';
