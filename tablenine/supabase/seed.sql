-- TableNine demo data. The prices below are examples for the demo only, not a real menu.
-- Safe to run more than once: rows with the same fixed ids are skipped.

update public.settings
set restaurant_name = 'Client Name',
    tagline = 'Order from your phone',
    brand_color = '#D51520',
    tax_percent = 5,
    tax_label = 'GST',
    welcome_offer = '10% off your first order',
    welcome_discount_percent = 10
where id;

insert into public.categories (id, name, position) values
  ('de000000-0000-4000-8000-000000000001', 'Starters', 1),
  ('de000000-0000-4000-8000-000000000002', 'Mains', 2),
  ('de000000-0000-4000-8000-000000000003', 'Breads', 3),
  ('de000000-0000-4000-8000-000000000004', 'Rice', 4),
  ('de000000-0000-4000-8000-000000000005', 'Drinks', 5)
on conflict (id) do nothing;

insert into public.menu_items (id, category_id, name, description, price_paise, veg, position) values
  ('de100000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000001', 'Paneer Tikka', 'Paneer cubes marinated in yogurt and spices, grilled in the tandoor.', 24900, true, 1),
  ('de100000-0000-4000-8000-000000000002', 'de000000-0000-4000-8000-000000000001', 'Veg Spring Roll', 'Crisp rolls filled with cabbage, carrot and noodles.', 15900, true, 2),
  ('de100000-0000-4000-8000-000000000003', 'de000000-0000-4000-8000-000000000001', 'Chicken Tikka', 'Boneless chicken marinated in yogurt and spices, grilled.', 28900, false, 3),
  ('de100000-0000-4000-8000-000000000004', 'de000000-0000-4000-8000-000000000002', 'Dal Makhani', 'Black lentils slow cooked with butter and cream.', 21900, true, 1),
  ('de100000-0000-4000-8000-000000000005', 'de000000-0000-4000-8000-000000000002', 'Paneer Butter Masala', 'Paneer in a smooth tomato and butter gravy.', 25900, true, 2),
  ('de100000-0000-4000-8000-000000000006', 'de000000-0000-4000-8000-000000000002', 'Veg Kolhapuri', 'Mixed vegetables in a spicy onion and coconut gravy.', 22900, true, 3),
  ('de100000-0000-4000-8000-000000000007', 'de000000-0000-4000-8000-000000000002', 'Butter Chicken', 'Chicken in a mild tomato and butter gravy.', 29900, false, 4),
  ('de100000-0000-4000-8000-000000000008', 'de000000-0000-4000-8000-000000000002', 'Mutton Rogan Josh', 'Mutton cooked in a Kashmiri style red gravy.', 36900, false, 5),
  ('de100000-0000-4000-8000-000000000009', 'de000000-0000-4000-8000-000000000003', 'Butter Naan', 'Soft tandoor bread brushed with butter.', 6500, true, 1),
  ('de100000-0000-4000-8000-000000000010', 'de000000-0000-4000-8000-000000000003', 'Tandoori Roti', 'Whole wheat bread baked in the tandoor.', 4000, true, 2),
  ('de100000-0000-4000-8000-000000000011', 'de000000-0000-4000-8000-000000000003', 'Garlic Naan', 'Naan topped with garlic and coriander.', 8000, true, 3),
  ('de100000-0000-4000-8000-000000000012', 'de000000-0000-4000-8000-000000000004', 'Jeera Rice', 'Basmati rice tempered with cumin.', 15900, true, 1),
  ('de100000-0000-4000-8000-000000000013', 'de000000-0000-4000-8000-000000000004', 'Veg Biryani', 'Basmati rice layered with vegetables and spices, served with raita.', 22900, true, 2),
  ('de100000-0000-4000-8000-000000000014', 'de000000-0000-4000-8000-000000000004', 'Chicken Biryani', 'Basmati rice layered with chicken and spices, served with raita.', 28900, false, 3),
  ('de100000-0000-4000-8000-000000000015', 'de000000-0000-4000-8000-000000000005', 'Sweet Lassi', 'Chilled yogurt drink, lightly sweet.', 9900, true, 1),
  ('de100000-0000-4000-8000-000000000016', 'de000000-0000-4000-8000-000000000005', 'Masala Chai', 'Tea with milk and spices.', 5000, true, 2)
on conflict (id) do nothing;

-- Demo table links: /t/de3000000000000000000001 up to 08 (codes are fixed so the demo link never changes)
insert into public.dining_tables (label, code, position) values
  ('1', 'de3000000000000000000001', 1),
  ('2', 'de3000000000000000000002', 2),
  ('3', 'de3000000000000000000003', 3),
  ('4', 'de3000000000000000000004', 4),
  ('5', 'de3000000000000000000005', 5),
  ('6', 'de3000000000000000000006', 6),
  ('7', 'de3000000000000000000007', 7),
  ('8', 'de3000000000000000000008', 8)
on conflict do nothing;

-- Demo dish pictures (files in public/menu).
update public.menu_items as m set image_url = p.url
from (values
  ('de100000-0000-4000-8000-000000000001'::uuid, '/menu/paneer-tikka.svg'),
  ('de100000-0000-4000-8000-000000000002'::uuid, '/menu/veg-spring-roll.svg'),
  ('de100000-0000-4000-8000-000000000003'::uuid, '/menu/chicken-tikka.svg'),
  ('de100000-0000-4000-8000-000000000004'::uuid, '/menu/dal-makhani.svg'),
  ('de100000-0000-4000-8000-000000000005'::uuid, '/menu/paneer-butter-masala.svg'),
  ('de100000-0000-4000-8000-000000000006'::uuid, '/menu/veg-kolhapuri.svg'),
  ('de100000-0000-4000-8000-000000000007'::uuid, '/menu/butter-chicken.svg'),
  ('de100000-0000-4000-8000-000000000008'::uuid, '/menu/mutton-rogan-josh.svg'),
  ('de100000-0000-4000-8000-000000000009'::uuid, '/menu/butter-naan.svg'),
  ('de100000-0000-4000-8000-000000000010'::uuid, '/menu/tandoori-roti.svg'),
  ('de100000-0000-4000-8000-000000000011'::uuid, '/menu/garlic-naan.svg'),
  ('de100000-0000-4000-8000-000000000012'::uuid, '/menu/jeera-rice.svg'),
  ('de100000-0000-4000-8000-000000000013'::uuid, '/menu/veg-biryani.svg'),
  ('de100000-0000-4000-8000-000000000014'::uuid, '/menu/chicken-biryani.svg'),
  ('de100000-0000-4000-8000-000000000015'::uuid, '/menu/sweet-lassi.svg'),
  ('de100000-0000-4000-8000-000000000016'::uuid, '/menu/masala-chai.svg')
) as p (id, url)
where m.id = p.id and m.image_url is null;

-- Cafe section: coffee, bakes and a pickup counter (choices follow the shape checked by menu_choices_valid).
insert into public.categories (id, name, position) values
  ('de000000-0000-4000-8000-000000000006', 'Coffee and bakes', 6)
on conflict (id) do nothing;

insert into public.menu_items (id, category_id, name, description, price_paise, veg, position, image_url, choices) values
  ('de100000-0000-4000-8000-000000000017', 'de000000-0000-4000-8000-000000000006', 'Cappuccino', 'Espresso with steamed milk and a thick layer of foam.', 16000, true, 1, '/menu/cappuccino.svg',
    '[{"name":"Size","pick":"one","required":true,"options":[{"name":"Regular","price_paise":0},{"name":"Large","price_paise":4000}]},{"name":"Milk","pick":"one","required":true,"options":[{"name":"Regular","price_paise":0},{"name":"Oat milk","price_paise":5000}]},{"name":"Extras","pick":"any","required":false,"options":[{"name":"Extra shot","price_paise":4000},{"name":"Hazelnut syrup","price_paise":3000}]}]'::jsonb),
  ('de100000-0000-4000-8000-000000000018', 'de000000-0000-4000-8000-000000000006', 'Cold Coffee', 'Chilled coffee blended with milk and ice.', 18000, true, 2, '/menu/cold-coffee.svg',
    '[{"name":"Size","pick":"one","required":true,"options":[{"name":"Regular","price_paise":0},{"name":"Large","price_paise":4000}]},{"name":"Extras","pick":"any","required":false,"options":[{"name":"Ice cream scoop","price_paise":5000},{"name":"Extra shot","price_paise":4000}]}]'::jsonb),
  ('de100000-0000-4000-8000-000000000019', 'de000000-0000-4000-8000-000000000006', 'Chocolate Muffin', 'Soft muffin with chocolate chips.', 12000, true, 3, '/menu/chocolate-muffin.svg',
    '[{"name":"How it''s served","pick":"one","required":true,"options":[{"name":"As is","price_paise":0},{"name":"Warmed","price_paise":0}]}]'::jsonb),
  ('de100000-0000-4000-8000-000000000020', 'de000000-0000-4000-8000-000000000006', 'Banana Walnut Bread', 'Moist banana loaf with walnuts. Eggless.', 14000, true, 4, '/menu/banana-bread.svg', '[]'::jsonb),
  ('de100000-0000-4000-8000-000000000021', 'de000000-0000-4000-8000-000000000006', 'Grilled Veg Sandwich', 'Grilled bread with vegetables, cheese and green chutney.', 15000, true, 5, '/menu/grilled-sandwich.svg',
    '[{"name":"Bread","pick":"one","required":true,"options":[{"name":"White","price_paise":0},{"name":"Multigrain","price_paise":2000}]}]'::jsonb)
on conflict (id) do nothing;

update public.menu_items
set choices = '[{"name":"Sugar","pick":"one","required":true,"options":[{"name":"Regular","price_paise":0},{"name":"Less sugar","price_paise":0},{"name":"No sugar","price_paise":0}]}]'::jsonb
where id = 'de100000-0000-4000-8000-000000000016' and choices = '[]'::jsonb;

-- The muffin's choice was first named "Serve", which read "Choose serve" on the menu. Renamed only if unchanged.
update public.menu_items
set choices = '[{"name":"How it''s served","pick":"one","required":true,"options":[{"name":"As is","price_paise":0},{"name":"Warmed","price_paise":0}]}]'::jsonb
where id = 'de100000-0000-4000-8000-000000000019'
  and choices = '[{"name":"Serve","pick":"one","required":true,"options":[{"name":"As is","price_paise":0},{"name":"Warmed","price_paise":0}]}]'::jsonb;

-- Pickup point: guests order at the counter and collect (the code comes from the table default).
insert into public.dining_tables (label, position, pickup) values
  ('Counter', 9, true)
on conflict do nothing;

-- Hotel rooms, stock and recipes: demo data for the room bill and inventory. Safe to run more than once.
insert into public.dining_tables (label, code, position, room) values
  ('101', 'de3000000000000000000101', 10, true),
  ('102', 'de3000000000000000000102', 11, true),
  ('201', 'de3000000000000000000201', 12, true)
on conflict do nothing;

insert into public.stock_items (id, name, unit, on_hand, reorder_level, mark_sold_out) values
  ('de200000-0000-4000-8000-000000000001', 'Paneer', 'kg', 5, 1, true),
  ('de200000-0000-4000-8000-000000000002', 'Milk', 'l', 20, 5, true),
  ('de200000-0000-4000-8000-000000000003', 'Tea leaves', 'g', 1000, 200, false),
  ('de200000-0000-4000-8000-000000000004', 'Basmati rice', 'kg', 15, 3, false),
  ('de200000-0000-4000-8000-000000000005', 'Butter', 'kg', 3, 0.5, false),
  ('de200000-0000-4000-8000-000000000006', 'Bottled water', 'pcs', 48, 12, false)
on conflict do nothing;

insert into public.recipe_lines (menu_item_id, stock_item_id, quantity) values
  ('de100000-0000-4000-8000-000000000001', 'de200000-0000-4000-8000-000000000001', 0.2),
  ('de100000-0000-4000-8000-000000000005', 'de200000-0000-4000-8000-000000000001', 0.15),
  ('de100000-0000-4000-8000-000000000005', 'de200000-0000-4000-8000-000000000005', 0.02),
  ('de100000-0000-4000-8000-000000000016', 'de200000-0000-4000-8000-000000000002', 0.15),
  ('de100000-0000-4000-8000-000000000016', 'de200000-0000-4000-8000-000000000003', 5),
  ('de100000-0000-4000-8000-000000000012', 'de200000-0000-4000-8000-000000000004', 0.15),
  ('de100000-0000-4000-8000-000000000013', 'de200000-0000-4000-8000-000000000004', 0.2)
on conflict (menu_item_id, stock_item_id) do nothing;
