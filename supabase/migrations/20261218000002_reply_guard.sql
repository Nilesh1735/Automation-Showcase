-- Auto-reply limits (src/lib/inbound.ts): each rule answers a person at most once in 10 minutes and 20 times an hour
-- in all, and a comment author past 10 comments an hour gets no more auto-replies. These indexes keep both checks
-- quick when a flood of messages or comments arrives.
create index if not exists rule_log_contact_idx on public.rule_log (contact_id, created_at desc);
create index if not exists comments_author_idx on public.comments (channel, author_id, created_at desc);
