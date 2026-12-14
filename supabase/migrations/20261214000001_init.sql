-- TableNine: one restaurant per database. Diners never reach the database directly: the app's server checks every
-- request and writes with the secret key. Staff reach it through their own sign-in, limited by the policies below.

create extension if not exists pgcrypto with schema extensions;

-- Staff ------------------------------------------------------------------------------------------------------------

create type public.staff_role as enum ('owner', 'manager', 'kitchen');

create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role public.staff_role not null default 'kitchen',
  created_at timestamptz not null default now()
);

-- Security definer so policies can ask without the staff table's own policy recursing.
create or replace function public.staff_role_of(uid uuid)
returns public.staff_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.staff where user_id = uid
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid())
$$;

create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role in ('owner', 'manager'))
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'owner')
$$;

-- Policies call these as the signed-in user, so `authenticated` keeps execute. Nobody else needs them.
revoke execute on function public.staff_role_of(uuid) from public, anon, authenticated;
revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_manager() from public, anon;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_manager() to authenticated;
grant execute on function public.is_owner() to authenticated;

-- Restaurant settings: exactly one row -----------------------------------------------------------------------------

create table public.settings (
  id boolean primary key default true check (id),
  restaurant_name text not null default 'Your restaurant' check (char_length(restaurant_name) between 1 and 80),
  tagline text not null default '' check (char_length(tagline) <= 140),
  address text not null default '' check (char_length(address) <= 200),
  brand_color text not null default '#D51520' check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  accepting_orders boolean not null default true,
  pay_at_counter boolean not null default true,
  pay_online boolean not null default false,
  tax_percent numeric(5, 2) not null default 0 check (tax_percent between 0 and 50),
  tax_label text not null default 'GST' check (char_length(tax_label) <= 20),
  welcome_offer_enabled boolean not null default true,
  welcome_offer text not null default 'A free starter with this order' check (char_length(welcome_offer) between 1 and 120),
  updated_at timestamptz not null default now()
);

insert into public.settings (id) values (true);

-- Menu -------------------------------------------------------------------------------------------------------------

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 240),
  price_paise integer not null check (price_paise between 0 and 10000000),
  veg boolean not null default true,
  available boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index menu_items_category_idx on public.menu_items (category_id, position);

-- Tables: each has a long random code printed in its QR -------------------------------------------------------------

create table public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (char_length(label) between 1 and 30),
  code text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

-- Guests: only diners who checked their number ---------------------------------------------------------------------

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (phone ~ '^\+91[6-9][0-9]{9}$'),
  name text not null default '' check (char_length(name) <= 60),
  marketing_opt_in boolean not null default false,
  opt_in_at timestamptz,
  opt_out_at timestamptz,
  welcome_offer_used boolean not null default false,
  visits integer not null default 0,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create table public.otp_challenges (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  table_id uuid references public.dining_tables (id) on delete set null,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index otp_challenges_phone_idx on public.otp_challenges (phone, created_at desc);
create index otp_challenges_table_idx on public.otp_challenges (table_id, created_at desc);
create index otp_challenges_created_idx on public.otp_challenges (created_at desc);

-- Counts one try at a code in a single statement, so parallel guesses can't share a count. Null means no tries are
-- left (or the code expired or was used): the server rejects the guess without checking it.
create or replace function public.otp_attempt(challenge uuid)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  update public.otp_challenges
     set attempts = attempts + 1
   where id = challenge
     and attempts < 5
     and verified_at is null
     and expires_at > now()
  returning attempts
$$;

revoke execute on function public.otp_attempt(uuid) from public, anon, authenticated;
grant execute on function public.otp_attempt(uuid) to service_role;

-- Orders -----------------------------------------------------------------------------------------------------------

create type public.order_status as enum ('placed', 'preparing', 'ready', 'served', 'cancelled');
create type public.payment_method as enum ('counter', 'online');
create type public.payment_status as enum ('unpaid', 'pending', 'paid', 'failed', 'refunded');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  table_id uuid references public.dining_tables (id) on delete set null,
  table_label text not null,
  guest_id uuid references public.guests (id) on delete set null,
  guest_name text not null default '',
  note text not null default '' check (char_length(note) <= 200),
  offer_text text not null default '',
  status public.order_status not null default 'placed',
  payment_method public.payment_method not null,
  payment_status public.payment_status not null default 'unpaid',
  subtotal_paise integer not null check (subtotal_paise >= 0),
  tax_paise integer not null default 0 check (tax_paise >= 0),
  total_paise integer not null check (total_paise >= 0),
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index orders_created_idx on public.orders (created_at desc);
create index orders_status_idx on public.orders (status, created_at desc);
create index orders_table_idx on public.orders (table_id, created_at desc);

-- The token in the diner's own status link, so a guessed order id alone reveals nothing. Kept apart from orders so
-- staff, who can read every order, never see it.
create table public.order_access (
  order_id uuid primary key references public.orders (id) on delete cascade,
  token text not null default encode(extensions.gen_random_bytes(16), 'hex')
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  menu_item_id uuid references public.menu_items (id) on delete set null,
  name text not null,
  veg boolean not null,
  unit_price_paise integer not null check (unit_price_paise >= 0),
  quantity integer not null check (quantity between 1 and 50)
);

create index order_items_order_idx on public.order_items (order_id);

-- Offers sent to guests who said yes --------------------------------------------------------------------------------

create table public.offer_campaigns (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 1 and 500),
  recipients integer not null default 0,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Keep updated_at honest ---------------------------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();

-- Kitchen staff may change an order's status, and mark an unpaid counter order paid, and nothing else.
create or replace function public.guard_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_manager() then
    if (new.table_id, new.table_label, new.guest_id, new.guest_name, new.note, new.offer_text, new.payment_method,
        new.subtotal_paise, new.tax_paise, new.total_paise, new.razorpay_order_id, new.razorpay_payment_id,
        new.created_at)
       is distinct from
       (old.table_id, old.table_label, old.guest_id, old.guest_name, old.note, old.offer_text, old.payment_method,
        old.subtotal_paise, old.tax_paise, old.total_paise, old.razorpay_order_id, old.razorpay_payment_id,
        old.created_at) then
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

create trigger orders_guard before update on public.orders for each row execute function public.guard_order_update();

-- Row level security: nothing for anonymous visitors; staff by role --------------------------------------------------

alter table public.staff enable row level security;
alter table public.settings enable row level security;
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.dining_tables enable row level security;
alter table public.guests enable row level security;
alter table public.otp_challenges enable row level security;
alter table public.orders enable row level security;
alter table public.order_access enable row level security;
alter table public.order_items enable row level security;
alter table public.offer_campaigns enable row level security;

create policy "staff read staff" on public.staff for select to authenticated using (public.is_staff());
create policy "owner manages staff" on public.staff for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

create policy "staff read settings" on public.settings for select to authenticated using (public.is_staff());
create policy "managers update settings" on public.settings for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy "staff read categories" on public.categories for select to authenticated using (public.is_staff());
create policy "managers manage categories" on public.categories for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy "staff read menu" on public.menu_items for select to authenticated using (public.is_staff());
create policy "managers manage menu" on public.menu_items for all to authenticated
  using (public.is_manager()) with check (public.is_manager());
-- Kitchen staff can mark a dish sold out.
create policy "staff toggle availability" on public.menu_items for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff read tables" on public.dining_tables for select to authenticated using (public.is_staff());
create policy "managers manage tables" on public.dining_tables for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy "managers read guests" on public.guests for select to authenticated using (public.is_manager());
create policy "managers update guests" on public.guests for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy "staff read orders" on public.orders for select to authenticated using (public.is_staff());
create policy "staff update orders" on public.orders for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff read order items" on public.order_items for select to authenticated using (public.is_staff());

create policy "managers read offers" on public.offer_campaigns for select to authenticated using (public.is_manager());
create policy "managers send offers" on public.offer_campaigns for insert to authenticated
  with check (public.is_manager() and created_by = auth.uid());

-- otp_challenges and order_access: no policies, so only the server (secret key) can touch them.
revoke all on table public.otp_challenges from anon, authenticated;
revoke all on table public.order_access from anon, authenticated;

-- Kitchen menu availability: kitchen staff may change only `available`.
create or replace function public.guard_menu_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_manager() then
    if (new.category_id, new.name, new.description, new.price_paise, new.veg, new.position)
       is distinct from (old.category_id, old.name, old.description, old.price_paise, old.veg, old.position) then
      raise exception 'Kitchen staff can only mark a dish available or sold out';
    end if;
  end if;
  return new;
end;
$$;

create trigger menu_items_guard before update on public.menu_items for each row execute function public.guard_menu_update();

-- Live kitchen screen: send order changes to signed-in staff (policies above still apply).
alter publication supabase_realtime add table public.orders;
