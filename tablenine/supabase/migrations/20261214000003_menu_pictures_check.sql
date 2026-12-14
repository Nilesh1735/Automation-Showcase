-- Postgres regular expressions allow at most 255 repeats, so the length limit moves out of the pattern.

alter table public.menu_items drop constraint if exists menu_items_image_url_check;

alter table public.menu_items
  add constraint menu_items_image_url_check
  check (
    image_url is null
    or (
      char_length(image_url) <= 500
      and image_url ~ '^(/menu/[a-z0-9-]+\.(svg|png|jpg|jpeg|webp)|https://[^\s"''<>]+)$'
    )
  );
