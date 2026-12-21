-- One outlet's numbers for the owner's chain view (/admin/chain): bills, payment split, orders, what is waiting now,
-- the 10 best sellers, stock running low and guest ratings, for bills and orders made from p_from up to p_to. Summed here
-- so a busy month isn't cut off by row limits. No guest names or phone numbers. Only the server (secret key) calls
-- it, from /api/chain/summary after checking the chain's shared secret.
create function public.chain_summary(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', (select restaurant_name from public.settings where id),
    'open', (select accepting_orders from public.settings where id),
    'bills', (
      select jsonb_build_object(
        'count', count(*) filter (where voided_at is null),
        'voided', count(*) filter (where voided_at is not null),
        'total', coalesce(sum(total_paise) filter (where voided_at is null), 0)
      )
      from public.invoices
      where created_at >= p_from and created_at < p_to
    ),
    'paidVia', (
      select coalesce(jsonb_object_agg(paid_via, jsonb_build_object('count', bills, 'total', total)), '{}'::jsonb)
      from (
        select paid_via, count(*) as bills, sum(total_paise) as total
        from public.invoices
        where created_at >= p_from and created_at < p_to and voided_at is null
        group by paid_via
      ) modes
    ),
    'orders', (
      select jsonb_build_object(
        'count', count(*) filter (where status <> 'cancelled'),
        'cancelled', count(*) filter (where status = 'cancelled')
      )
      from public.orders
      where created_at >= p_from and created_at < p_to
    ),
    'kitchen', (
      select jsonb_build_object(
        'placed', count(*) filter (where status = 'placed'),
        'preparing', count(*) filter (where status = 'preparing'),
        'ready', count(*) filter (where status = 'ready')
      )
      from public.orders
      where status in ('placed', 'preparing', 'ready')
    ),
    -- The same orders as the Billing page's open bills.
    'unpaid', (
      select jsonb_build_object('count', count(*), 'total', coalesce(sum(total_paise), 0))
      from public.orders
      where invoice_id is null
        and status <> 'cancelled'
        and payment_status <> 'paid'
        and payment_method <> 'room'
        and (payment_method <> 'online' or payment_status = 'failed')
    ),
    'topDishes', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name, 'quantity', quantity) order by quantity desc, name), '[]'::jsonb)
      from (
        select items.name, sum(items.quantity)::integer as quantity
        from public.order_items items
        join public.orders o on o.id = items.order_id
        where o.created_at >= p_from and o.created_at < p_to and o.status <> 'cancelled'
        group by items.name
        order by quantity desc, items.name
        limit 10
      ) dishes
    ),
    'lowStock', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name, 'onHand', on_hand, 'reorderLevel', reorder_level, 'unit', unit) order by name), '[]'::jsonb)
      from (
        select name, on_hand, reorder_level, unit
        from public.stock_items
        where active and on_hand <= reorder_level
        order by name
        limit 20
      ) low
    ),
    'lowStockCount', (select count(*) from public.stock_items where active and on_hand <= reorder_level),
    'rating', (
      select jsonb_build_object('count', count(*), 'average', round(avg(rating), 2))
      from public.order_feedback
      where created_at >= p_from and created_at < p_to
    )
  )
$$;

revoke execute on function public.chain_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.chain_summary(timestamptz, timestamptz) to service_role;
