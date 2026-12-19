-- A link where guests can rate the venue (a Google review link), shown once their order is complete. Empty hides it.
alter table public.settings
  add column review_url text not null default ''
    constraint settings_review_url_check
    check (review_url = '' or (char_length(review_url) <= 500 and review_url ~ '^https://[^\s"''<>]+$'));
