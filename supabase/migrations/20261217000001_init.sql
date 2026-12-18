-- SyncNine: one business per database. Staff reach the database through their own sign-in, limited by the policies
-- below. Meta's webhooks and the scheduler write with the secret key after the server has checked each request.
-- Access tokens and app secrets live in connection_secrets, which only the server's secret key can read.

create extension if not exists pgcrypto with schema extensions;

-- Staff ------------------------------------------------------------------------------------------------------------

create type public.staff_role as enum ('owner', 'admin', 'agent');

create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role public.staff_role not null default 'agent',
  created_at timestamptz not null default now()
);

-- Security definer so policies can ask without the staff table's own policy recursing.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid())
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role in ('owner', 'admin'))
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

revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_owner() to authenticated;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Connections ------------------------------------------------------------------------------------------------------

-- One row per connection: the Meta app (app id, shared by all three channels), WhatsApp, Facebook and Instagram.
-- `details` holds what staff may see (ids, names, granted permissions); never a token.
create table public.connections (
  kind text primary key check (kind in ('meta_app', 'whatsapp', 'facebook', 'instagram')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 16384),
  connected boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Tokens and secrets, encrypted by the app (AES-GCM) before they get here. Never readable with a staff sign-in.
create table public.connection_secrets (
  kind text primary key references public.connections (kind) on delete cascade,
  sealed text not null check (char_length(sealed) <= 16384),
  updated_at timestamptz not null default now()
);

create trigger connections_touch before update on public.connections for each row execute function public.touch_updated_at();
create trigger connection_secrets_touch before update on public.connection_secrets
  for each row execute function public.touch_updated_at();

insert into public.connections (kind) values ('meta_app'), ('whatsapp'), ('facebook'), ('instagram');

-- Settings ---------------------------------------------------------------------------------------------------------

create table public.settings (
  id boolean primary key default true check (id),
  business_name text not null default 'SyncNine' check (char_length(business_name) between 1 and 80),
  time_zone text not null default 'Asia/Kolkata' check (char_length(time_zone) between 1 and 64),
  -- Templates and campaigns go only to contacts who opted in (WhatsApp).
  opt_in_only boolean not null default false,
  away_on boolean not null default false,
  away_text text not null default '' check (char_length(away_text) <= 1000),
  -- Seven entries, Monday first: {"open": true, "from": "09:00", "to": "18:00"}.
  away_hours jsonb not null default '[
    {"open": true, "from": "09:00", "to": "18:00"},
    {"open": true, "from": "09:00", "to": "18:00"},
    {"open": true, "from": "09:00", "to": "18:00"},
    {"open": true, "from": "09:00", "to": "18:00"},
    {"open": true, "from": "09:00", "to": "18:00"},
    {"open": true, "from": "10:00", "to": "14:00"},
    {"open": false, "from": "10:00", "to": "14:00"}
  ]'::jsonb check (jsonb_typeof(away_hours) = 'array' and jsonb_array_length(away_hours) = 7),
  -- An open chat waiting longer than this for a reply is marked "Reply due".
  reply_within_minutes integer not null default 10 check (reply_within_minutes between 1 and 1440),
  -- When Meta last delivered a signed update, for the connection checks.
  last_webhook_at timestamptz,
  updated_at timestamptz not null default now()
);

create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();
insert into public.settings default values;

-- Contacts and conversations ---------------------------------------------------------------------------------------

create type public.channel as enum ('whatsapp', 'instagram', 'facebook');
create type public.conversation_status as enum ('open', 'pending', 'resolved');

-- One person on one channel: a WhatsApp number, a Messenger page-scoped id or an Instagram-scoped id.
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  channel public.channel not null,
  external_id text not null check (char_length(external_id) between 1 and 64),
  name text not null default '' check (char_length(name) <= 120),
  username text not null default '' check (char_length(username) <= 120),
  opted_in boolean not null default false,
  opted_out boolean not null default false,
  is_lead boolean not null default false,
  created_at timestamptz not null default now(),
  unique (channel, external_id)
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  channel public.channel not null,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  status public.conversation_status not null default 'open',
  assignee uuid references public.staff (user_id) on delete set null,
  unread integer not null default 0 check (unread >= 0),
  last_customer_at timestamptz,
  last_message_at timestamptz not null default now(),
  last_preview text not null default '' check (char_length(last_preview) <= 200),
  away_sent_at timestamptz,
  unique (channel, contact_id)
);

create index conversations_list_idx on public.conversations (channel, last_message_at desc);

create type public.message_direction as enum ('in', 'out');
create type public.message_sender as enum ('customer', 'team', 'auto', 'campaign');
create type public.message_status as enum ('received', 'queued', 'sent', 'delivered', 'read', 'failed');

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  direction public.message_direction not null,
  sender public.message_sender not null,
  kind text not null default 'text' check (char_length(kind) <= 24),
  body text not null default '' check (char_length(body) <= 4096),
  -- {"path": "...", "mime": "...", "name": "..."} for media kept in the private media bucket.
  media jsonb check (media is null or jsonb_typeof(media) = 'object'),
  -- How it went out: a template, a flow, an auto-reply rule, a campaign, a private reply.
  note text not null default '' check (char_length(note) <= 200),
  meta_id text unique check (char_length(meta_id) <= 200),
  status public.message_status not null,
  error text not null default '' check (char_length(error) <= 500),
  sent_by uuid references public.staff (user_id) on delete set null,
  created_at timestamptz not null default now()
);

create index messages_conversation_idx on public.messages (conversation_id, created_at);

-- WhatsApp templates, flows and campaigns --------------------------------------------------------------------------

create table public.templates (
  id uuid primary key default gen_random_uuid(),
  meta_id text unique check (char_length(meta_id) <= 64),
  -- Postgres caps a regex repeat count at 255, so the length is checked on its own.
  name text not null check (name ~ '^[a-z0-9_]+$' and char_length(name) <= 512),
  language text not null check (language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
  category text not null check (category in ('MARKETING', 'UTILITY', 'AUTHENTICATION')),
  status text not null default 'PENDING' check (char_length(status) <= 32),
  reason text not null default '' check (char_length(reason) <= 500),
  components jsonb not null default '[]'::jsonb check (jsonb_typeof(components) = 'array'),
  updated_at timestamptz not null default now(),
  unique (name, language)
);

create trigger templates_touch before update on public.templates for each row execute function public.touch_updated_at();

create table public.flows (
  id uuid primary key default gen_random_uuid(),
  meta_id text unique check (char_length(meta_id) <= 64),
  name text not null check (char_length(name) between 1 and 80),
  category text not null check (category in (
    'SIGN_UP', 'SIGN_IN', 'APPOINTMENT_BOOKING', 'LEAD_GENERATION', 'CONTACT_US', 'CUSTOMER_SUPPORT', 'SURVEY', 'OTHER'
  )),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED', 'DEPRECATED', 'BLOCKED', 'THROTTLED')),
  -- The screen builder's own description of the form; flow_json is what was uploaded to Meta.
  screens jsonb not null default '[]'::jsonb check (jsonb_typeof(screens) = 'array'),
  flow_json jsonb,
  errors text not null default '' check (char_length(errors) <= 2000),
  created_at timestamptz not null default now()
);

create table public.flow_sessions (
  id uuid primary key default gen_random_uuid(),
  flow_id uuid not null references public.flows (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  token text not null unique check (char_length(token) between 8 and 80),
  status text not null default 'sent' check (status in ('sent', 'completed')),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  template_id uuid not null references public.templates (id) on delete restrict,
  -- For each template variable, where its value comes from: {"1": {"column": "name"}} or {"1": {"text": "Friday"}}.
  variables jsonb not null default '{}'::jsonb check (jsonb_typeof(variables) = 'object'),
  -- A header photo, video or PDF uploaded to storage (signed for Meta when the campaign sends).
  header_media_path text not null default '' check (char_length(header_media_path) <= 200),
  status text not null default 'scheduled' check (status in ('scheduled', 'sending', 'done', 'cancelled')),
  send_at timestamptz not null default now(),
  created_by uuid references public.staff (user_id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.campaign_recipients (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  phone text not null check (phone ~ '^[0-9]{8,15}$'),
  name text not null default '' check (char_length(name) <= 120),
  values jsonb not null default '{}'::jsonb check (jsonb_typeof(values) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  meta_id text unique check (char_length(meta_id) <= 200),
  error text not null default '' check (char_length(error) <= 500),
  sent_at timestamptz,
  unique (campaign_id, phone)
);

create index campaign_recipients_pending_idx on public.campaign_recipients (campaign_id, status);

-- Automation rules ------------------------------------------------------------------------------------------------

create table public.rules (
  id uuid primary key default gen_random_uuid(),
  channel public.channel not null,
  trigger text not null check (trigger in ('message', 'comment')),
  name text not null check (char_length(name) between 1 and 60),
  -- Empty means any message or comment.
  keywords text[] not null default '{}' check (cardinality(keywords) <= 20),
  match text not null default 'contains' check (match in ('contains', 'exact', 'regex')),
  -- WhatsApp: text, template or flow. Instagram and Facebook: the public and private reply texts.
  action text not null check (action in ('text', 'template', 'flow', 'reply')),
  reply text not null default '' check (char_length(reply) <= 1000),
  private_reply text not null default '' check (char_length(private_reply) <= 1000),
  template_id uuid references public.templates (id) on delete set null,
  flow_id uuid references public.flows (id) on delete set null,
  -- Comment rules: only these posts (Meta ids), or every post when empty.
  post_ids text[] not null default '{}' check (cardinality(post_ids) <= 50),
  followers_only boolean not null default false,
  -- Lower comes first; the first matching rule replies.
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index rules_lookup_idx on public.rules (channel, trigger, active, position);

create table public.rule_log (
  id bigint generated always as identity primary key,
  rule_id uuid references public.rules (id) on delete set null,
  rule_name text not null default '' check (char_length(rule_name) <= 60),
  channel public.channel not null,
  contact_id uuid references public.contacts (id) on delete set null,
  outcome text not null check (outcome in ('sent', 'failed', 'skipped')),
  detail text not null default '' check (char_length(detail) <= 500),
  created_at timestamptz not null default now()
);

create index rule_log_created_idx on public.rule_log (created_at desc);

-- Posts and comments -----------------------------------------------------------------------------------------------

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null default gen_random_uuid(),
  channel public.channel not null check (channel in ('instagram', 'facebook')),
  kind text not null check (kind in ('text', 'photo', 'video', 'reel', 'story', 'carousel')),
  caption text not null default '' check (char_length(caption) <= 2200),
  -- [{"path": "...", "mime": "image/jpeg"}] in the media bucket.
  media jsonb not null default '[]'::jsonb check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 10),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'publishing', 'published', 'failed', 'cancelled')),
  publish_at timestamptz,
  repeat_weekly boolean not null default false,
  -- Instagram: the media container waiting to finish processing.
  container_id text check (char_length(container_id) <= 64),
  attempts integer not null default 0,
  meta_id text check (char_length(meta_id) <= 128),
  permalink text not null default '' check (char_length(permalink) <= 500),
  error text not null default '' check (char_length(error) <= 500),
  published_at timestamptz,
  created_by uuid references public.staff (user_id) on delete set null,
  created_at timestamptz not null default now()
);

create index posts_due_idx on public.posts (status, publish_at);
create index posts_calendar_idx on public.posts (publish_at);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  channel public.channel not null check (channel in ('instagram', 'facebook')),
  post_meta_id text not null check (char_length(post_meta_id) <= 128),
  meta_id text not null unique check (char_length(meta_id) <= 128),
  parent_meta_id text check (char_length(parent_meta_id) <= 128),
  author_id text not null default '' check (char_length(author_id) <= 64),
  author_name text not null default '' check (char_length(author_name) <= 120),
  body text not null default '' check (char_length(body) <= 2200),
  from_business boolean not null default false,
  hidden boolean not null default false,
  private_replied boolean not null default false,
  created_at timestamptz not null default now()
);

create index comments_post_idx on public.comments (channel, post_meta_id, created_at);

-- Server helpers: one contact and one chat per person and channel, even when Meta sends two events at once --------

create or replace function public.ensure_conversation(
  p_channel public.channel,
  p_external_id text,
  p_name text,
  p_username text
)
returns table (contact_id uuid, conversation_id uuid, created boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- The output columns share names with table columns (contact_id); inside queries, names mean the columns.
#variable_conflict use_column
declare
  v_contact uuid;
  v_conversation uuid;
  v_created boolean := false;
begin
  insert into public.contacts (channel, external_id, name, username)
  values (p_channel, p_external_id, left(coalesce(p_name, ''), 120), left(coalesce(p_username, ''), 120))
  on conflict (channel, external_id) do update
    set name = case when excluded.name <> '' then excluded.name else public.contacts.name end,
        username = case when excluded.username <> '' then excluded.username else public.contacts.username end
  returning id, (xmax = 0) into v_contact, v_created;

  insert into public.conversations (channel, contact_id)
  values (p_channel, v_contact)
  on conflict (channel, contact_id) do update set channel = excluded.channel
  returning id into v_conversation;

  return query select v_contact, v_conversation, v_created;
end;
$$;

-- Moves a chat to the top after a message. A customer's message reopens it and counts as unread.
create or replace function public.bump_conversation(
  p_conversation uuid,
  p_from_customer boolean,
  p_at timestamptz,
  p_preview text
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.conversations
     set last_message_at = greatest(last_message_at, p_at),
         last_preview = case when p_at >= last_message_at then left(p_preview, 200) else last_preview end,
         last_customer_at = case when p_from_customer then greatest(coalesce(last_customer_at, p_at), p_at)
                                 else last_customer_at end,
         unread = case when p_from_customer then unread + 1 else unread end,
         status = case when p_from_customer then 'open'::public.conversation_status else status end
   where id = p_conversation
$$;

revoke execute on function public.ensure_conversation(public.channel, text, text, text) from public, anon, authenticated;
grant execute on function public.ensure_conversation(public.channel, text, text, text) to service_role;
revoke execute on function public.bump_conversation(uuid, boolean, timestamptz, text) from public, anon, authenticated;
grant execute on function public.bump_conversation(uuid, boolean, timestamptz, text) to service_role;

-- Logs ---------------------------------------------------------------------------------------------------------------

create table public.logs (
  id bigint generated always as identity primary key,
  area text not null check (area in (
    'campaign', 'messaging', 'automation', 'webhook', 'templates', 'flows', 'media', 'api', 'system', 'posting', 'connect'
  )),
  channel public.channel,
  level text not null default 'info' check (level in ('info', 'error')),
  body text not null check (char_length(body) <= 1000),
  created_at timestamptz not null default now()
);

create index logs_created_idx on public.logs (created_at desc);

-- Per-network limits (sign-in and session refresh), as in TableNine ------------------------------------------------

create table public.visitor_hits (
  id bigint generated always as identity primary key,
  kind text not null,
  visitor text not null,
  created_at timestamptz not null default now()
);

create index visitor_hits_lookup on public.visitor_hits (kind, visitor, created_at);
create index visitor_hits_age on public.visitor_hits (created_at);

create or replace function public.visitor_take(hit_kind text, checks jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  item jsonb;
  hit_key text;
  minute_limit integer;
  hour_limit integer;
  minute_count integer;
  hour_count integer;
  frees_at timestamptz;
  minute_frees_at timestamptz;
  refused_scope text;
  refused_until timestamptz;
  taken bigint[] := '{}';
  new_id bigint;
begin
  if hit_kind not in ('sign_in', 'refresh')
     or jsonb_typeof(checks) is distinct from 'array'
     or jsonb_array_length(checks) not between 1 and 4 then
    raise exception 'visitor_take: invalid arguments';
  end if;

  for hit_key in
    select distinct c.value->>'visitor' from jsonb_array_elements(checks) as c(value) order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('visitor_take|' || hit_kind || '|' || hit_key, 0));
  end loop;

  delete from public.visitor_hits where created_at < now() - interval '1 hour';

  for item in select value from jsonb_array_elements(checks) loop
    hit_key := item->>'visitor';
    minute_limit := (item->>'per_minute')::integer;
    hour_limit := (item->>'per_hour')::integer;
    if coalesce(hit_key !~ '^[0-9a-f]{64}$' or minute_limit < 1 or hour_limit < 1, true) then
      raise exception 'visitor_take: invalid check';
    end if;

    select count(*) filter (where created_at > now() - interval '1 minute'), count(*)
      into minute_count, hour_count
      from public.visitor_hits
     where kind = hit_kind and visitor = hit_key and created_at > now() - interval '1 hour';

    frees_at := null;
    if hour_count >= hour_limit then
      select created_at + interval '1 hour' into frees_at
        from public.visitor_hits
       where kind = hit_kind and visitor = hit_key and created_at > now() - interval '1 hour'
       order by created_at desc
       limit 1 offset hour_limit - 1;
    end if;
    if minute_count >= minute_limit then
      select created_at + interval '1 minute' into minute_frees_at
        from public.visitor_hits
       where kind = hit_kind and visitor = hit_key and created_at > now() - interval '1 minute'
       order by created_at desc
       limit 1 offset minute_limit - 1;
      frees_at := greatest(frees_at, minute_frees_at);
    end if;
    if frees_at is not null and (refused_until is null or frees_at > refused_until) then
      refused_until := frees_at;
      refused_scope := item->>'scope';
    end if;
  end loop;

  if refused_until is not null then
    return jsonb_build_object(
      'ok', false,
      'scope', refused_scope,
      'retry_after', greatest(1, ceil(extract(epoch from refused_until - now())))::integer
    );
  end if;

  for item in select value from jsonb_array_elements(checks) loop
    insert into public.visitor_hits (kind, visitor) values (hit_kind, item->>'visitor') returning id into new_id;
    taken := taken || new_id;
  end loop;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(taken));
end;
$$;

create or replace function public.visitor_release(hit_ids bigint[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.visitor_hits where id = any(hit_ids[1:4]);
$$;

revoke execute on function public.visitor_take(text, jsonb) from public, anon, authenticated;
grant execute on function public.visitor_take(text, jsonb) to service_role;
revoke execute on function public.visitor_release(bigint[]) from public, anon, authenticated;
grant execute on function public.visitor_release(bigint[]) to service_role;

-- Campaign counts by status, for the campaigns list. Runs as the caller, so the staff read policy applies.
create function public.campaign_stats(p_ids uuid[])
returns table (campaign_id uuid, status text, total bigint)
language sql stable security invoker set search_path = ''
as $$
  select r.campaign_id, r.status, count(*)
  from public.campaign_recipients r
  where r.campaign_id = any(p_ids)
  group by r.campaign_id, r.status
$$;
revoke execute on function public.campaign_stats(uuid[]) from public, anon;
grant execute on function public.campaign_stats(uuid[]) to authenticated, service_role;

-- Policies -----------------------------------------------------------------------------------------------------------

alter table public.staff enable row level security;
alter table public.connections enable row level security;
alter table public.connection_secrets enable row level security;
alter table public.settings enable row level security;
alter table public.contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.templates enable row level security;
alter table public.flows enable row level security;
alter table public.flow_sessions enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;
alter table public.rules enable row level security;
alter table public.rule_log enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.logs enable row level security;
alter table public.visitor_hits enable row level security;

-- Nobody signed out reads anything. Secrets and limiter hits are for the server's secret key only.
revoke all on all tables in schema public from anon;
revoke all on table public.connection_secrets from authenticated;
revoke all on table public.visitor_hits from authenticated;

create policy "staff read staff" on public.staff for select to authenticated using (public.is_staff());
create policy "owner manages staff" on public.staff for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

create policy "staff read connections" on public.connections for select to authenticated using (public.is_staff());

create policy "staff read settings" on public.settings for select to authenticated using (public.is_staff());
create policy "admins update settings" on public.settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "staff read contacts" on public.contacts for select to authenticated using (public.is_staff());
create policy "staff update contacts" on public.contacts for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff read conversations" on public.conversations for select to authenticated using (public.is_staff());
create policy "staff update conversations" on public.conversations for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff read messages" on public.messages for select to authenticated using (public.is_staff());

create policy "staff read templates" on public.templates for select to authenticated using (public.is_staff());
create policy "staff read flows" on public.flows for select to authenticated using (public.is_staff());
create policy "staff read flow sessions" on public.flow_sessions for select to authenticated using (public.is_staff());

create policy "staff read campaigns" on public.campaigns for select to authenticated using (public.is_staff());
create policy "staff read campaign recipients" on public.campaign_recipients for select to authenticated
  using (public.is_staff());

create policy "staff read rules" on public.rules for select to authenticated using (public.is_staff());
create policy "admins manage rules" on public.rules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "staff read rule log" on public.rule_log for select to authenticated using (public.is_staff());

create policy "staff read posts" on public.posts for select to authenticated using (public.is_staff());
create policy "staff read comments" on public.comments for select to authenticated using (public.is_staff());
create policy "staff read logs" on public.logs for select to authenticated using (public.is_staff());

-- Staff may change only these columns; everything else goes through the server, which checks the person's role first.
revoke update on table public.contacts from authenticated;
grant update (opted_in, opted_out, is_lead, name) on table public.contacts to authenticated;
revoke update on table public.conversations from authenticated;
grant update (status, assignee, unread) on table public.conversations to authenticated;
revoke insert, delete on table public.contacts, public.conversations from authenticated;
revoke insert, update, delete on table public.messages, public.templates, public.flows, public.flow_sessions,
  public.campaigns, public.campaign_recipients, public.rule_log, public.posts, public.comments, public.logs,
  public.connections from authenticated;

-- Live updates for the inbox.
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.conversations;
alter publication supabase_realtime add table public.comments;

-- Media: a private bucket. Staff read through short-lived signed links made by the server, and upload through
-- one-file signed upload links. Only the kinds of file SyncNine keeps (src/lib/storage.ts), up to 100 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 104857600, array[
  'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'audio/ogg', 'audio/mpeg', 'audio/aac',
  'audio/mp4', 'application/pdf'
])
on conflict (id) do nothing;
