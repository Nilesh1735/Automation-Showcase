import { accountColumns, accountFunctions, accountRelations, accountTables } from "@/lib/db/accounts";
import type { Schema } from "@/lib/db/engine";
import {
  bumpConversation,
  campaignStats,
  captureLead,
  ensureConversation,
  leadHooks,
  staffHooks
} from "@/lib/db/functions";
import { now } from "@/lib/db/shared";

/**
 * SyncNine's database: one per business. Staff work under their own sign-in, held to `access` below. Meta's webhooks
 * and the scheduler write as the server, after it has checked each request. Tokens and app secrets live in
 * connection_secrets, encrypted by the app, and only the server reads them.
 */
const channels = "('whatsapp', 'instagram', 'facebook')";
const openStages = "('new', 'contacted', 'booked')";
const allStages = "('new', 'contacted', 'booked', 'won', 'lost')";
const weekday = `{"open": true, "from": "09:00", "to": "18:00"}`;
const hours = `[${weekday}, ${weekday}, ${weekday}, ${weekday}, ${weekday}, {"open": true, "from": "10:00", "to": "14:00"}, {"open": false, "from": "10:00", "to": "14:00"}]`;
const object = (name: string, most: number) =>
  `check (json_valid(${name}) and json_type(${name}) = 'object' and length(cast(${name} as blob)) <= ${most})`;
const list = (name: string, most: number) =>
  `check (json_valid(${name}) and json_type(${name}) = 'array' and json_array_length(${name}) <= ${most})`;
const flag = (name: string, start = 0) => `${name} integer not null default ${start} check (${name} in (0, 1))`;

const tables = `
create table staff (
  user_id text primary key references accounts (user_id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  role text not null default 'agent' check (role in ('owner', 'admin', 'agent')),
  created_at text not null default ${now}
) strict;

-- The Meta app (shared by all three channels), WhatsApp, Facebook and Instagram. "details" is what staff may see.
create table connections (
  kind text primary key check (kind in ('meta_app', 'whatsapp', 'facebook', 'instagram')),
  details text not null default '{}' ${object("details", 16384)},
  ${flag("connected")},
  updated_at text not null default ${now}
) strict;
insert into connections (kind) values ('meta_app'), ('whatsapp'), ('facebook'), ('instagram');

create table connection_secrets (
  kind text primary key references connections (kind) on delete cascade,
  sealed text not null check (length(sealed) <= 16384),
  updated_at text not null default ${now}
) strict;

create table settings (
  id integer primary key default 1 check (id = 1),
  business_name text not null default 'SyncNine' check (length(business_name) between 1 and 80),
  time_zone text not null default 'Asia/Kolkata' check (length(time_zone) between 1 and 64),
  ${flag("opt_in_only")},
  ${flag("away_on")},
  away_text text not null default '' check (length(away_text) <= 1000),
  -- Seven entries, Monday first.
  away_hours text not null default '${hours}' check (json_valid(away_hours) and json_type(away_hours) = 'array' and json_array_length(away_hours) = 7),
  reply_within_minutes integer not null default 10 check (reply_within_minutes between 1 and 1440),
  last_webhook_at text,
  updated_at text not null default ${now},
  lead_stage_names text not null default '{"new": "New", "contacted": "Contacted", "booked": "Booked", "won": "Won", "lost": "Lost"}'
    ${object("lead_stage_names", 1000)}
    check (json_type(lead_stage_names, '$.new') is not null and json_type(lead_stage_names, '$.contacted') is not null
      and json_type(lead_stage_names, '$.booked') is not null and json_type(lead_stage_names, '$.won') is not null
      and json_type(lead_stage_names, '$.lost') is not null),
  lead_assign text not null default 'nobody' check (lead_assign in ('nobody', 'person', 'turns')),
  lead_assignee text references staff (user_id) on delete set null,
  -- Who takes turns. Empty means the whole team.
  lead_turns text not null default '[]' ${list("lead_turns", 100)},
  lead_last_assignee text references staff (user_id) on delete set null,
  lead_follow_up_days integer default 1 check (lead_follow_up_days between 0 and 60),
  last_tick_at text
) strict;
insert into settings default values;

-- One person on one channel: a WhatsApp number, a Messenger page-scoped id or an Instagram-scoped id.
create table contacts (
  id text primary key,
  channel text not null check (channel in ${channels}),
  external_id text not null check (length(external_id) between 1 and 64),
  name text not null default '' check (length(name) <= 120),
  username text not null default '' check (length(username) <= 120),
  ${flag("opted_in")},
  ${flag("opted_out")},
  ${flag("is_lead")},
  created_at text not null default ${now},
  unique (channel, external_id)
) strict;

create table conversations (
  id text primary key,
  channel text not null check (channel in ${channels}),
  contact_id text not null references contacts (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'pending', 'resolved')),
  assignee text references staff (user_id) on delete set null,
  unread integer not null default 0 check (unread >= 0),
  last_customer_at text,
  last_message_at text not null default ${now},
  last_preview text not null default '' check (length(last_preview) <= 200),
  away_sent_at text,
  unique (channel, contact_id)
) strict;
create index conversations_list_idx on conversations (channel, last_message_at desc);
create index conversations_contact_idx on conversations (contact_id);

create table messages (
  id text primary key,
  conversation_id text not null references conversations (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  sender text not null check (sender in ('customer', 'team', 'auto', 'campaign')),
  kind text not null default 'text' check (length(kind) <= 24),
  body text not null default '' check (length(body) <= 4096),
  -- {"path": "...", "mime": "...", "name": "..."} for a file kept in storage.
  media text check (media is null or (json_valid(media) and json_type(media) = 'object')),
  -- How it went out: a template, a flow, an auto-reply rule, a campaign, a private reply.
  note text not null default '' check (length(note) <= 200),
  meta_id text unique check (length(meta_id) <= 200),
  status text not null check (status in ('received', 'queued', 'sent', 'delivered', 'read', 'failed')),
  error text not null default '' check (length(error) <= 500),
  sent_by text references staff (user_id) on delete set null,
  created_at text not null default ${now}
) strict;
create index messages_conversation_idx on messages (conversation_id, created_at);
create index messages_created_idx on messages (direction, created_at desc);

create table templates (
  id text primary key,
  meta_id text unique check (length(meta_id) <= 64),
  name text not null check (length(name) between 1 and 512),
  language text not null,
  category text not null check (category in ('MARKETING', 'UTILITY', 'AUTHENTICATION')),
  status text not null default 'PENDING' check (length(status) <= 32),
  reason text not null default '' check (length(reason) <= 500),
  components text not null default '[]' ${list("components", 1000)},
  updated_at text not null default ${now},
  unique (name, language)
) strict;

create table flows (
  id text primary key,
  meta_id text unique check (length(meta_id) <= 64),
  name text not null check (length(name) between 1 and 80),
  category text not null check (category in (
    'SIGN_UP', 'SIGN_IN', 'APPOINTMENT_BOOKING', 'LEAD_GENERATION', 'CONTACT_US', 'CUSTOMER_SUPPORT', 'SURVEY', 'OTHER'
  )),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED', 'DEPRECATED', 'BLOCKED', 'THROTTLED')),
  -- The screen builder's own description of the form; flow_json is what was uploaded to Meta.
  screens text not null default '[]' ${list("screens", 1000)},
  flow_json text check (flow_json is null or json_valid(flow_json)),
  errors text not null default '' check (length(errors) <= 2000),
  created_at text not null default ${now}
) strict;

create table flow_sessions (
  id text primary key,
  flow_id text not null references flows (id) on delete cascade,
  contact_id text not null references contacts (id) on delete cascade,
  token text not null unique check (length(token) between 8 and 80),
  status text not null default 'sent' check (status in ('sent', 'completed')),
  answers text not null default '{}' ${object("answers", 1000000)},
  created_at text not null default ${now},
  completed_at text
) strict;

create table campaigns (
  id text primary key,
  name text not null check (length(name) between 1 and 80),
  template_id text not null references templates (id) on delete restrict,
  -- For each template variable, where its value comes from: {"1": {"column": "name"}} or {"1": {"text": "Friday"}}.
  variables text not null default '{}' ${object("variables", 1000000)},
  header_media_path text not null default '' check (length(header_media_path) <= 200),
  -- paused: held for a day without getting through, so someone has to press Continue.
  status text not null default 'scheduled' check (status in ('scheduled', 'sending', 'paused', 'done', 'cancelled')),
  send_at text not null default ${now},
  created_by text references staff (user_id) on delete set null,
  created_at text not null default ${now},
  finished_at text,
  hold_until text,
  hold_reason text not null default '' check (length(hold_reason) <= 500),
  holds integer not null default 0 check (holds >= 0),
  held_since text
) strict;

create table campaign_recipients (
  id integer primary key autoincrement,
  campaign_id text not null references campaigns (id) on delete cascade,
  phone text not null,
  name text not null default '' check (length(name) <= 120),
  "values" text not null default '{}' check (json_valid("values") and json_type("values") = 'object'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  meta_id text unique check (length(meta_id) <= 200),
  error text not null default '' check (length(error) <= 500),
  sent_at text,
  -- Tries that Meta couldn't take. Whoever has the fewest goes next, so one number can't block the rest.
  tries integer not null default 0 check (tries >= 0),
  unique (campaign_id, phone)
) strict;
create index campaign_recipients_pending_idx on campaign_recipients (campaign_id, status);

create table rules (
  id text primary key,
  channel text not null check (channel in ${channels}),
  "trigger" text not null check ("trigger" in ('message', 'comment')),
  name text not null check (length(name) between 1 and 60),
  -- Empty means any message or comment.
  keywords text not null default '[]' ${list("keywords", 20)},
  "match" text not null default 'contains' check ("match" in ('contains', 'exact', 'regex')),
  -- WhatsApp: text, template or flow. Instagram and Facebook: the public and private reply texts.
  action text not null check (action in ('text', 'template', 'flow', 'reply')),
  reply text not null default '' check (length(reply) <= 1000),
  private_reply text not null default '' check (length(private_reply) <= 1000),
  template_id text references templates (id) on delete set null,
  flow_id text references flows (id) on delete set null,
  -- Comment rules: only these posts (Meta ids), or every post when empty.
  post_ids text not null default '[]' ${list("post_ids", 50)},
  ${flag("followers_only")},
  -- Lower comes first; the first matching rule replies.
  position integer not null default 0,
  ${flag("active", 1)},
  ${flag("save_lead")},
  created_at text not null default ${now}
) strict;
create index rules_lookup_idx on rules (channel, "trigger", active, position);

create table rule_log (
  id integer primary key autoincrement,
  rule_id text references rules (id) on delete set null,
  rule_name text not null default '' check (length(rule_name) <= 60),
  channel text not null check (channel in ${channels}),
  contact_id text references contacts (id) on delete set null,
  outcome text not null check (outcome in ('sent', 'failed', 'skipped')),
  detail text not null default '' check (length(detail) <= 500),
  created_at text not null default ${now}
) strict;
create index rule_log_created_idx on rule_log (created_at desc);
create index rule_log_contact_idx on rule_log (contact_id, created_at desc);
create index rule_log_rule_idx on rule_log (rule_id);

create table posts (
  id text primary key,
  group_id text not null,
  channel text not null check (channel in ('instagram', 'facebook')),
  kind text not null check (kind in ('text', 'photo', 'video', 'reel', 'story', 'carousel')),
  caption text not null default '' check (length(caption) <= 2200),
  media text not null default '[]' ${list("media", 10)},
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'publishing', 'published', 'failed', 'cancelled')),
  publish_at text,
  ${flag("repeat_weekly")},
  -- Instagram: the media container waiting to finish processing.
  container_id text check (length(container_id) <= 64),
  attempts integer not null default 0,
  meta_id text check (length(meta_id) <= 128),
  permalink text not null default '' check (length(permalink) <= 500),
  error text not null default '' check (length(error) <= 500),
  published_at text,
  created_by text references staff (user_id) on delete set null,
  created_at text not null default ${now},
  -- Brand collabs: Instagram accounts invited to co-author, and the "Paid partnership" label. Not on stories.
  collaborators text not null default '[]' ${list("collaborators", 3)},
  ${flag("paid_partnership")},
  constraint posts_collabs_fit check (
    (json_array_length(collaborators) = 0 and not paid_partnership) or (channel = 'instagram' and kind not in ('text', 'story'))
  )
) strict;
create index posts_due_idx on posts (status, publish_at);
create index posts_calendar_idx on posts (publish_at);

create table comments (
  id text primary key,
  channel text not null check (channel in ('instagram', 'facebook')),
  post_meta_id text not null check (length(post_meta_id) <= 128),
  meta_id text not null unique check (length(meta_id) <= 128),
  parent_meta_id text check (length(parent_meta_id) <= 128),
  author_id text not null default '' check (length(author_id) <= 64),
  author_name text not null default '' check (length(author_name) <= 120),
  body text not null default '' check (length(body) <= 2200),
  ${flag("from_business")},
  ${flag("hidden")},
  ${flag("private_replied")},
  created_at text not null default ${now}
) strict;
create index comments_post_idx on comments (channel, post_meta_id, created_at);
create index comments_author_idx on comments (channel, author_id, created_at desc);

create table logs (
  id integer primary key autoincrement,
  area text not null check (area in (
    'campaign', 'messaging', 'automation', 'webhook', 'templates', 'flows', 'media', 'api', 'system', 'posting',
    'connect', 'leads'
  )),
  channel text check (channel in ${channels}),
  level text not null default 'info' check (level in ('info', 'error')),
  body text not null check (length(body) <= 1000),
  created_at text not null default ${now}
) strict;
create index logs_created_idx on logs (created_at desc);

-- The subscription, as the Console last reported it. Only the server reads or writes it.
create table subscription (
  id integer primary key default 1 check (id = 1),
  -- Tells the Console which client this is. Empty on the Studio's own workspace, which never checks in.
  licence text not null default '' check (licence = '' or length(licence) = 47),
  -- Until the first check answers, a workspace runs as normal: a failed or missing check never pauses anyone.
  status text not null default 'active'
    check (status in ('unpaid', 'trial', 'active', 'due', 'overdue', 'expired', 'paused', 'cancelled')),
  covered_until text,
  pauses_after text,
  pay_url text not null default '' check (length(pay_url) <= 500),
  checked_at text,
  tried_at text,
  problem text not null default '' check (length(problem) <= 300)
) strict;
insert into subscription default values;

-- A WhatsApp link (and its QR code) that opens a ready message ending in the link's code.
create table lead_links (
  id text primary key,
  name text not null check (length(name) between 1 and 60),
  code text not null unique,
  message text not null check (length(message) between 1 and 300),
  ${flag("active", 1)},
  created_by text references staff (user_id) on delete set null,
  created_at text not null default ${now}
) strict;

create table leads (
  id text primary key,
  -- Empty for someone added by hand who hasn't written yet.
  contact_id text references contacts (id) on delete set null,
  channel text check (channel in ${channels}),
  name text not null default '' check (length(name) <= 120),
  username text not null default '' check (length(username) <= 120),
  phone text not null default '',
  source text not null check (source in ('form', 'keyword', 'link', 'ad', 'chat', 'manual')),
  source_detail text not null default '' check (length(source_detail) <= 200),
  link_id text references lead_links (id) on delete set null,
  need text not null default '' check (length(need) <= 500),
  answers text not null default '{}' ${object("answers", 16384)},
  ad text not null default '{}' ${object("ad", 4096)},
  stage text not null default 'new' check (stage in ${allStages}),
  lost_reason text not null default '' check (length(lost_reason) <= 300),
  assignee text references staff (user_id) on delete set null,
  follow_up_on text,
  follow_up_note text not null default '' check (length(follow_up_note) <= 300),
  -- How many times they asked while this lead was open.
  enquiries integer not null default 1 check (enquiries >= 1),
  last_enquiry_at text not null default ${now},
  created_by text references staff (user_id) on delete set null,
  created_at text not null default ${now},
  updated_at text not null default ${now},
  closed_at text,
  constraint leads_lost_needs_a_reason check ((stage = 'lost') = (lost_reason <> ''))
) strict;
-- One open lead per person. A won or lost one stays as history, and the next enquiry starts a new lead.
create unique index leads_one_open_idx on leads (contact_id) where contact_id is not null and stage in ${openStages};
create index leads_stage_idx on leads (stage, created_at desc);
create index leads_created_idx on leads (created_at desc);
create index leads_follow_up_idx on leads (follow_up_on) where follow_up_on is not null;
create index leads_phone_idx on leads (phone) where phone <> '';
create index leads_link_idx on leads (link_id) where link_id is not null;

create table lead_events (
  id integer primary key autoincrement,
  lead_id text not null references leads (id) on delete cascade,
  kind text not null check (kind in ('created', 'enquiry', 'stage', 'assigned', 'follow_up', 'note')),
  stage text check (stage in ${allStages}),
  body text not null default '' check (length(body) <= 2000),
  -- Empty when SyncNine did it.
  actor text references staff (user_id) on delete set null,
  created_at text not null default ${now},
  constraint lead_events_note_has_text check (kind <> 'note' or body <> '')
) strict;
create index lead_events_lead_idx on lead_events (lead_id, id desc);
`;

const phone = /^[0-9]{8,15}$/;

export const schema: Schema = {
  migrations: [accountTables + tables],
  tables: {
    ...accountColumns,
    staff: { key: "user_id", columns: { user_id: "id", name: "text", role: "text", created_at: "time" } },
    connections: {
      key: "kind",
      touch: true,
      columns: { kind: "text", details: "json", connected: "boolean", updated_at: "time" }
    },
    connection_secrets: { key: "kind", touch: true, columns: { kind: "text", sealed: "text", updated_at: "time" } },
    settings: {
      key: "id",
      touch: true,
      columns: {
        id: "boolean",
        business_name: "text",
        time_zone: "text",
        opt_in_only: "boolean",
        away_on: "boolean",
        away_text: "text",
        away_hours: "json",
        reply_within_minutes: "number",
        last_webhook_at: "time?",
        updated_at: "time",
        lead_stage_names: "json",
        lead_assign: "text",
        lead_assignee: "id?",
        lead_turns: "json",
        lead_last_assignee: "id?",
        lead_follow_up_days: "number?",
        last_tick_at: "time?"
      }
    },
    contacts: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        channel: "text",
        external_id: "text",
        name: "text",
        username: "text",
        opted_in: "boolean",
        opted_out: "boolean",
        is_lead: "boolean",
        created_at: "time"
      }
    },
    conversations: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        channel: "text",
        contact_id: "id",
        status: "text",
        assignee: "id?",
        unread: "number",
        last_customer_at: "time?",
        last_message_at: "time",
        last_preview: "text",
        away_sent_at: "time?"
      }
    },
    messages: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        conversation_id: "id",
        direction: "text",
        sender: "text",
        kind: "text",
        body: "text",
        media: "json?",
        note: "text",
        meta_id: "text?",
        status: "text",
        error: "text",
        sent_by: "id?",
        created_at: "time"
      }
    },
    templates: {
      key: "id",
      newIds: ["id"],
      touch: true,
      patterns: { name: /^[a-z0-9_]+$/, language: /^[a-z]{2,3}(_[A-Z]{2})?$/ },
      columns: {
        id: "id",
        meta_id: "text?",
        name: "text",
        language: "text",
        category: "text",
        status: "text",
        reason: "text",
        components: "json",
        updated_at: "time"
      }
    },
    flows: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        meta_id: "text?",
        name: "text",
        category: "text",
        status: "text",
        screens: "json",
        flow_json: "json?",
        errors: "text",
        created_at: "time"
      }
    },
    flow_sessions: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        flow_id: "id",
        contact_id: "id",
        token: "text",
        status: "text",
        answers: "json",
        created_at: "time",
        completed_at: "time?"
      }
    },
    campaigns: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        name: "text",
        template_id: "id",
        variables: "json",
        header_media_path: "text",
        status: "text",
        send_at: "time",
        created_by: "id?",
        created_at: "time",
        finished_at: "time?",
        hold_until: "time?",
        hold_reason: "text",
        holds: "number",
        held_since: "time?"
      }
    },
    campaign_recipients: {
      key: "id",
      patterns: { phone },
      columns: {
        id: "number",
        campaign_id: "id",
        phone: "text",
        name: "text",
        values: "json",
        status: "text",
        meta_id: "text?",
        error: "text",
        sent_at: "time?",
        tries: "number"
      }
    },
    rules: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        channel: "text",
        trigger: "text",
        name: "text",
        keywords: "json",
        match: "text",
        action: "text",
        reply: "text",
        private_reply: "text",
        template_id: "id?",
        flow_id: "id?",
        post_ids: "json",
        followers_only: "boolean",
        position: "number",
        active: "boolean",
        save_lead: "boolean",
        created_at: "time"
      }
    },
    rule_log: {
      key: "id",
      columns: {
        id: "number",
        rule_id: "id?",
        rule_name: "text",
        channel: "text",
        contact_id: "id?",
        outcome: "text",
        detail: "text",
        created_at: "time"
      }
    },
    posts: {
      key: "id",
      newIds: ["id", "group_id"],
      columns: {
        id: "id",
        group_id: "id",
        channel: "text",
        kind: "text",
        caption: "text",
        media: "json",
        status: "text",
        publish_at: "time?",
        repeat_weekly: "boolean",
        container_id: "text?",
        attempts: "number",
        meta_id: "text?",
        permalink: "text",
        error: "text",
        published_at: "time?",
        created_by: "id?",
        created_at: "time",
        collaborators: "json",
        paid_partnership: "boolean"
      }
    },
    comments: {
      key: "id",
      newIds: ["id"],
      columns: {
        id: "id",
        channel: "text",
        post_meta_id: "text",
        meta_id: "text",
        parent_meta_id: "text?",
        author_id: "text",
        author_name: "text",
        body: "text",
        from_business: "boolean",
        hidden: "boolean",
        private_replied: "boolean",
        created_at: "time"
      }
    },
    logs: {
      key: "id",
      columns: { id: "number", area: "text", channel: "text?", level: "text", body: "text", created_at: "time" }
    },
    subscription: {
      key: "id",
      patterns: { pay_url: /^(https?:\/\/.*)?$/ },
      columns: {
        id: "boolean",
        licence: "text",
        status: "text",
        covered_until: "date?",
        pauses_after: "date?",
        pay_url: "text",
        checked_at: "time?",
        tried_at: "time?",
        problem: "text"
      }
    },
    lead_links: {
      key: "id",
      newIds: ["id"],
      patterns: { code: /^[A-Z0-9]{4,8}$/ },
      columns: {
        id: "id",
        name: "text",
        code: "text",
        message: "text",
        active: "boolean",
        created_by: "id?",
        created_at: "time"
      }
    },
    leads: {
      key: "id",
      newIds: ["id"],
      patterns: { phone: /^([0-9]{8,15})?$/ },
      columns: {
        id: "id",
        contact_id: "id?",
        channel: "text?",
        name: "text",
        username: "text",
        phone: "text",
        source: "text",
        source_detail: "text",
        link_id: "id?",
        need: "text",
        answers: "json",
        ad: "json",
        stage: "text",
        lost_reason: "text",
        assignee: "id?",
        follow_up_on: "date?",
        follow_up_note: "text",
        enquiries: "number",
        last_enquiry_at: "time",
        created_by: "id?",
        created_at: "time",
        updated_at: "time",
        closed_at: "time?"
      }
    },
    lead_events: {
      key: "id",
      columns: {
        id: "number",
        lead_id: "id",
        kind: "text",
        stage: "text?",
        body: "text",
        actor: "id?",
        created_at: "time"
      }
    }
  },
  relations: [
    ...accountRelations,
    { from: "staff", column: "user_id", to: "accounts" },
    { from: "connection_secrets", column: "kind", to: "connections" },
    { from: "conversations", column: "contact_id", to: "contacts" },
    { from: "conversations", column: "assignee", to: "staff" },
    { from: "messages", column: "conversation_id", to: "conversations" },
    { from: "messages", column: "sent_by", to: "staff" },
    { from: "flow_sessions", column: "flow_id", to: "flows" },
    { from: "flow_sessions", column: "contact_id", to: "contacts" },
    { from: "campaigns", column: "template_id", to: "templates" },
    { from: "campaign_recipients", column: "campaign_id", to: "campaigns" },
    { from: "rules", column: "template_id", to: "templates" },
    { from: "rules", column: "flow_id", to: "flows" },
    { from: "rule_log", column: "rule_id", to: "rules" },
    { from: "rule_log", column: "contact_id", to: "contacts" },
    { from: "leads", column: "contact_id", to: "contacts" },
    { from: "leads", column: "link_id", to: "lead_links" },
    { from: "leads", column: "assignee", to: "staff" },
    { from: "lead_events", column: "lead_id", to: "leads" },
    { from: "lead_events", column: "actor", to: "staff" }
  ],
  // Not listed, so for the server only: accounts, sessions, links, connection_secrets, subscription.
  access: {
    staff: { read: "staff", insert: { level: "owner" }, update: { level: "owner" }, remove: "owner" },
    connections: { read: "staff" },
    settings: { read: "staff", update: { level: "admin" } },
    contacts: { read: "staff", update: { level: "staff", columns: ["opted_in", "opted_out", "is_lead", "name"] } },
    conversations: { read: "staff", update: { level: "staff", columns: ["status", "assignee", "unread"] } },
    messages: { read: "staff" },
    templates: { read: "staff" },
    flows: { read: "staff" },
    flow_sessions: { read: "staff" },
    campaigns: { read: "staff" },
    campaign_recipients: { read: "staff" },
    rules: { read: "staff", insert: { level: "admin" }, update: { level: "admin" }, remove: "admin" },
    rule_log: { read: "staff" },
    posts: { read: "staff" },
    comments: { read: "staff" },
    logs: { read: "staff" },
    leads: {
      read: "staff",
      update: {
        level: "staff",
        columns: ["name", "phone", "need", "stage", "lost_reason", "assignee", "follow_up_on", "follow_up_note"]
      },
      remove: "admin"
    },
    // Staff add notes under their own name; the rest of a lead's history writes itself.
    lead_events: {
      read: "staff",
      insert: {
        level: "staff",
        columns: ["lead_id", "kind", "body", "actor"],
        allow: (row, userId) => row.kind === "note" && row.actor === userId
      }
    },
    lead_links: { read: "staff", insert: { level: "admin" }, update: { level: "admin" }, remove: "admin" }
  },
  hooks: { leads: leadHooks, staff: staffHooks },
  functions: {
    ...accountFunctions,
    ensure_conversation: ensureConversation,
    bump_conversation: bumpConversation,
    campaign_stats: campaignStats,
    capture_lead: captureLead
  },
  live: ["messages", "conversations", "comments"]
};
