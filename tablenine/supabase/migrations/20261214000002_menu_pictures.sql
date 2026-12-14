-- A picture for each dish: a file shipped with the site (/menu/...) or an https link.

alter table public.menu_items
  add column image_url text
  check (image_url is null or image_url ~ '^(/menu/[a-z0-9-]+\.(svg|png|jpg|jpeg|webp)|https://[^\s"''<>]{1,490})$');

create or replace function public.guard_menu_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_manager() then
    if (new.category_id, new.name, new.description, new.price_paise, new.veg, new.position, new.image_url)
       is distinct from (old.category_id, old.name, old.description, old.price_paise, old.veg, old.position, old.image_url) then
      raise exception 'Kitchen staff can only mark a dish available or sold out';
    end if;
  end if;
  return new;
end;
$$;
