-- The client's own logo, shown on printed QR stands. Empty until a manager adds a link.

alter table public.settings
  add column logo_url text
  constraint settings_logo_url_check check (
    logo_url is null
    or (char_length(logo_url) <= 500 and logo_url ~ '^https://[^\s"''<>]+$')
  );
