/*
 * Brand collabs: up to three Instagram accounts invited to co-author a post, and Instagram's "Paid partnership" label.
 * Instagram takes both on photos, reels and carousels, not stories.
 */
alter table public.posts
  add column collaborators text[] not null default '{}' check (cardinality(collaborators) <= 3),
  add column paid_partnership boolean not null default false,
  add constraint posts_collabs_fit check (
    (cardinality(collaborators) = 0 and not paid_partnership) or (channel = 'instagram' and kind not in ('text', 'story'))
  );
