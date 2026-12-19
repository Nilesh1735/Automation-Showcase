-- Inventory: stock items (ingredients like milk or paneer, or whole products like a bottle of water), recipes that say
-- how much of each a dish uses, and a log of every change to stock. Stock goes down when the kitchen accepts an order
-- (it moves to preparing, ready or served), not when a guest places it, so unaccepted orders can't empty the stock;
-- it comes back if the order is cancelled, moved back or removed. An item can mark its dishes sold out when it runs out; they
-- come back when it is restocked, unless staff switched them off themselves.
--
-- Recipes are per dish, not per choice: a Large uses what a Regular uses. Writes go through the app's server after it
-- checks the staff member's role; staff sign-ins can read stock but not change it directly.

-- 1. Tables --------------------------------------------------------------------------------------------------------

create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  unit text not null check (unit in ('kg', 'g', 'l', 'ml', 'pcs')),
  on_hand numeric(14, 3) not null default 0 check (on_hand between -1000000000 and 1000000000),
  reorder_level numeric(14, 3) not null default 0 check (reorder_level between 0 and 1000000000),
  mark_sold_out boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index stock_items_name_idx on public.stock_items (lower(name));

create table public.recipe_lines (
  menu_item_id uuid not null references public.menu_items (id) on delete cascade,
  stock_item_id uuid not null references public.stock_items (id) on delete restrict,
  quantity numeric(12, 3) not null check (quantity > 0 and quantity <= 100000),
  primary key (menu_item_id, stock_item_id)
);

create index recipe_lines_stock_idx on public.recipe_lines (stock_item_id);

-- Every change to stock. on_hand is kept equal to the sum of an item's changes by the trigger below, including when
-- an order's rows are deleted with it.
create table public.stock_movements (
  id bigint generated always as identity primary key,
  stock_item_id uuid not null references public.stock_items (id) on delete cascade,
  change numeric(14, 3) not null check (change <> 0 and change between -1000000000 and 1000000000),
  reason text not null check (reason in ('order', 'purchase', 'waste', 'count')),
  order_id uuid references public.orders (id) on delete cascade,
  cost_paise integer check (cost_paise is null or cost_paise between 0 and 100000000),
  note text not null default '' check (char_length(note) <= 200),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint stock_movements_order_reason check ((reason = 'order') = (order_id is not null))
);

create index stock_movements_item_idx on public.stock_movements (stock_item_id, created_at desc);
create index stock_movements_order_idx on public.stock_movements (order_id) where order_id is not null;
create index stock_movements_created_idx on public.stock_movements (created_at desc);

-- Set when stock, not staff, made a dish sold out, so a restock brings back only those dishes.
alter table public.menu_items add column stock_out boolean not null default false;

-- 2. Keeping stock and dishes in step ------------------------------------------------------------------------------

-- Dishes that use an item marked "sold out when it runs out" go sold out when it reaches zero, and come back once
-- every such item they use is above zero again, if stock was what switched them off.
create or replace function public.stock_sync_menu(p_item uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.menu_items m
     set available = false, stock_out = true
   where m.available
     and exists (
       select 1
         from public.recipe_lines r
         join public.stock_items s on s.id = r.stock_item_id
        where r.menu_item_id = m.id and s.id = p_item and s.mark_sold_out and s.active and s.on_hand <= 0
     );

  update public.menu_items m
     set available = true, stock_out = false
   where m.stock_out
     and m.id in (select r.menu_item_id from public.recipe_lines r where r.stock_item_id = p_item)
     and not exists (
       select 1
         from public.recipe_lines r
         join public.stock_items s on s.id = r.stock_item_id
        where r.menu_item_id = m.id and s.mark_sold_out and s.active and s.on_hand <= 0
     );
end;
$$;

create or replace function public.stock_movement_apply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item uuid;
  v_delta numeric;
  v_after numeric;
begin
  if tg_op = 'INSERT' then
    v_item := new.stock_item_id;
    v_delta := new.change;
  else
    v_item := old.stock_item_id;
    v_delta := -old.change;
  end if;
  update public.stock_items s set on_hand = s.on_hand + v_delta, updated_at = now() where s.id = v_item
  returning s.on_hand into v_after;
  -- Dishes only need checking when the item crosses zero; the item may also be gone (deleted with its log).
  if v_after is not null and ((v_after - v_delta) > 0) is distinct from (v_after > 0) then
    perform public.stock_sync_menu(v_item);
  end if;
  return null;
end;
$$;

create trigger stock_movements_apply after insert or delete on public.stock_movements
  for each row execute function public.stock_movement_apply();

-- Orders the kitchen has accepted hold their stock.
create or replace function public.stock_held(p_status public.order_status)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status::text in ('preparing', 'ready', 'served')
$$;

-- Takes an order's stock: one change per stock item, in a fixed order so two orders at once can't deadlock.
create or replace function public.stock_take_for_order(p_order uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into public.stock_movements (stock_item_id, change, reason, order_id)
  select r.stock_item_id, -sum(r.quantity * i.quantity), 'order', p_order
    from public.order_items i
    join public.recipe_lines r on r.menu_item_id = i.menu_item_id
    join public.stock_items s on s.id = r.stock_item_id
   where i.order_id = p_order and s.active
   group by r.stock_item_id
  having sum(r.quantity * i.quantity) <> 0
   order by r.stock_item_id;
end;
$$;

-- A dish added to an order that already holds stock takes its share at once.
create or replace function public.stock_take_for_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.menu_item_id is null then
    return null;
  end if;
  if not exists (select 1 from public.orders o where o.id = new.order_id and public.stock_held(o.status)) then
    return null;
  end if;
  insert into public.stock_movements (stock_item_id, change, reason, order_id)
  select r.stock_item_id, -(r.quantity * new.quantity), 'order', new.order_id
    from public.recipe_lines r
    join public.stock_items s on s.id = r.stock_item_id
   where r.menu_item_id = new.menu_item_id and s.active
   order by r.stock_item_id;
  return null;
end;
$$;

create trigger order_items_stock after insert on public.order_items
  for each row execute function public.stock_take_for_item();

-- Accepting an order takes its stock; cancelling it, or moving it back to placed, gives the stock back.
create or replace function public.stock_follow_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.stock_held(old.status) and not public.stock_held(new.status) then
    delete from public.stock_movements m where m.order_id = new.id and m.reason = 'order';
  elsif public.stock_held(new.status) and not public.stock_held(old.status) then
    perform public.stock_take_for_order(new.id);
  end if;
  return null;
end;
$$;

create trigger orders_stock after update of status on public.orders
  for each row execute function public.stock_follow_status();

-- A dish switched on or off by staff is theirs again: a later restock won't switch it back on by itself.
create or replace function public.menu_stock_flag()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.available is distinct from old.available and new.stock_out is not distinct from old.stock_out then
    new.stock_out := false;
  end if;
  return new;
end;
$$;

create trigger menu_items_stock_flag before update on public.menu_items
  for each row execute function public.menu_stock_flag();

-- Kitchen staff may mark a dish available or sold out, and nothing else. Updates made inside the stock functions above
-- run as the database owner, not as the signed-in staff member, and pass.
create or replace function public.guard_menu_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user::text <> 'authenticated' then
    return new;
  end if;
  if auth.uid() is not null and not public.is_manager() then
    if (new.category_id, new.name, new.description, new.price_paise, new.veg, new.position, new.image_url, new.choices,
        new.stock_out)
       is distinct from
       (old.category_id, old.name, old.description, old.price_paise, old.veg, old.position, old.image_url, old.choices,
        old.stock_out)
    then
      raise exception 'Kitchen staff can only mark a dish available or sold out';
    end if;
  end if;
  return new;
end;
$$;

-- 3. Changes staff make --------------------------------------------------------------------------------------------

-- A purchase (adds), wastage (takes away) or a count (sets the stock to what was counted). The item is locked first,
-- so two counts at once can't both apply their difference.
create or replace function public.record_stock(
  p_item uuid,
  p_reason text,
  p_amount numeric,
  p_cost integer,
  p_note text,
  p_by uuid
)
returns numeric
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_on_hand numeric;
  v_change numeric;
begin
  if p_reason not in ('purchase', 'waste', 'count') then
    raise exception 'Choose purchase, wastage or count';
  end if;
  if p_amount is null or p_amount < 0 or p_amount > 1000000 or (p_reason <> 'count' and p_amount = 0) then
    raise exception 'Enter an amount';
  end if;
  select s.on_hand into v_on_hand from public.stock_items s where s.id = p_item for update;
  if v_on_hand is null then
    raise exception 'That stock item doesn''t exist';
  end if;
  v_change := case p_reason when 'purchase' then p_amount when 'waste' then -p_amount else p_amount - v_on_hand end;
  if v_change <> 0 then
    insert into public.stock_movements (stock_item_id, change, reason, cost_paise, note, created_by)
    values (p_item, v_change, p_reason, case when p_reason = 'purchase' then p_cost end, left(coalesce(p_note, ''), 200),
            p_by);
  end if;
  select s.on_hand into v_on_hand from public.stock_items s where s.id = p_item;
  return v_on_hand;
end;
$$;

-- Replaces a dish's recipe in one step: [{"stock_item_id": uuid, "quantity": number}], at most 20 lines.
create or replace function public.set_recipe(p_menu_item uuid, p_lines jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 20 then
    raise exception 'A recipe can have up to 20 items';
  end if;
  if not exists (select 1 from public.menu_items m where m.id = p_menu_item) then
    raise exception 'That dish doesn''t exist';
  end if;
  delete from public.recipe_lines r where r.menu_item_id = p_menu_item;
  insert into public.recipe_lines (menu_item_id, stock_item_id, quantity)
  select p_menu_item, (line ->> 'stock_item_id')::uuid, (line ->> 'quantity')::numeric
    from jsonb_array_elements(p_lines) as line;
  -- A recipe that now uses an item already at zero follows it.
  perform public.stock_sync_menu(r.stock_item_id) from public.recipe_lines r where r.menu_item_id = p_menu_item;
end;
$$;

-- 4. Who may call what ---------------------------------------------------------------------------------------------

revoke execute on function public.stock_sync_menu(uuid) from public, anon, authenticated;
revoke execute on function public.stock_movement_apply() from public, anon, authenticated;
revoke execute on function public.stock_take_for_item() from public, anon, authenticated;
revoke execute on function public.stock_follow_status() from public, anon, authenticated;
revoke execute on function public.stock_take_for_order(uuid) from public, anon, authenticated;
revoke execute on function public.stock_held(public.order_status) from public, anon, authenticated;
revoke execute on function public.menu_stock_flag() from public, anon, authenticated;
revoke execute on function public.record_stock(uuid, text, numeric, integer, text, uuid) from public, anon, authenticated;
revoke execute on function public.set_recipe(uuid, jsonb) from public, anon, authenticated;

grant execute on function public.record_stock(uuid, text, numeric, integer, text, uuid) to service_role;
grant execute on function public.set_recipe(uuid, jsonb) to service_role;
grant execute on function public.stock_sync_menu(uuid) to service_role;

-- 5. Row level security --------------------------------------------------------------------------------------------

alter table public.stock_items enable row level security;
alter table public.recipe_lines enable row level security;
alter table public.stock_movements enable row level security;

create policy "staff read stock" on public.stock_items for select to authenticated using (public.is_staff());
create policy "staff read recipes" on public.recipe_lines for select to authenticated using (public.is_staff());
-- The log holds purchase costs, so only owners and managers (who run the stock page) read it.
create policy "managers read stock log" on public.stock_movements for select to authenticated using (public.is_manager());

revoke all on table public.stock_items, public.recipe_lines, public.stock_movements from anon;
revoke insert, update, delete, truncate, references, trigger
  on table public.stock_items, public.recipe_lines, public.stock_movements from authenticated;
