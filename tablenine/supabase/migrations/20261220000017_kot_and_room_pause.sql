-- Kitchen tickets (KOT) and a separate pause for room orders.
--
-- 1. Room service can pause on its own: accepting_orders now covers tables and counters, and accepting_room_orders
--    covers hotel rooms. Rooms start in the same state as the restaurant, so nothing changes until staff use it.
-- 2. Every KOT print is recorded: which order, when, by whom, and whether the kitchen printer printed it by itself.
--    record_kot hands each order's automatic print to one device only, so two printers, or a reloaded screen, never
--    print the same ticket twice. Reprints are always allowed and counted.

alter table public.settings
  add column accepting_room_orders boolean not null default true;

update public.settings set accepting_room_orders = accepting_orders;

create table public.kot_prints (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  auto boolean not null default false,
  staff_id uuid references auth.users (id) on delete set null,
  printed_at timestamptz not null default now()
);

create unique index kot_prints_one_auto on public.kot_prints (order_id) where auto;
create index kot_prints_order_idx on public.kot_prints (order_id, printed_at);

-- Records a print and returns its copy number (1 for the first ticket). An automatic print of an order that already
-- has a ticket, or of a cancelled or missing order, records nothing and returns 0, so that device prints nothing.
create function public.record_kot(p_order uuid, p_auto boolean, p_staff uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  order_status public.order_status;
  copies integer;
begin
  -- Locking the order makes two devices asking at once take turns.
  select status into order_status from public.orders where id = p_order for update;
  if not found or order_status = 'cancelled' then
    return 0;
  end if;
  if p_auto and exists (select 1 from public.kot_prints where order_id = p_order) then
    return 0;
  end if;
  insert into public.kot_prints (order_id, auto, staff_id) values (p_order, p_auto, p_staff);
  select count(*) into copies from public.kot_prints where order_id = p_order;
  return copies;
end;
$$;

revoke execute on function public.record_kot(uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.record_kot(uuid, boolean, uuid) to service_role;

alter table public.kot_prints enable row level security;
create policy "staff read kot prints" on public.kot_prints for select to authenticated using (public.is_staff());

revoke all on table public.kot_prints from public, anon, authenticated;
grant select on table public.kot_prints to authenticated;
grant all on table public.kot_prints to service_role;

alter publication supabase_realtime add table public.kot_prints;

notify pgrst, 'reload schema';
