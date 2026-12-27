/*
 * Leads: people who asked about something, from the first message to won or lost.
 *
 * A lead comes in by a completed WhatsApp form, a rule marked "Save as a lead", a lead link or QR code, a
 * click-to-WhatsApp ad, a chat staff marked, or by hand. The server adds them all through capture_lead(), so one
 * person has at most one open lead: asking again updates it. Staff work on leads with their own sign-in; only owners
 * and admins delete them or change the lead settings.
 */

-- Lead links: a WhatsApp link (and its QR code) that opens a ready message ending in the link's code.
create table public.lead_links (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  code text not null unique check (code ~ '^[A-Z0-9]{4,8}$'),
  message text not null check (char_length(message) between 1 and 300),
  active boolean not null default true,
  created_by uuid references public.staff (user_id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  -- Empty for someone added by hand who hasn't written on WhatsApp, Instagram or Facebook yet.
  contact_id uuid references public.contacts (id) on delete set null,
  channel public.channel,
  name text not null default '' check (char_length(name) <= 120),
  username text not null default '' check (char_length(username) <= 120),
  phone text not null default '' check (phone = '' or phone ~ '^[0-9]{8,15}$'),
  -- How they first came in, and which form, rule, link or ad it was.
  source text not null check (source in ('form', 'keyword', 'link', 'ad', 'chat', 'manual')),
  source_detail text not null default '' check (char_length(source_detail) <= 200),
  link_id uuid references public.lead_links (id) on delete set null,
  -- What they want, in their words or a staff member's.
  need text not null default '' check (char_length(need) <= 500),
  -- The latest form's answers, by question.
  answers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 16384),
  -- A click-to-WhatsApp ad: {"id": "...", "url": "...", "headline": "...", "click": "..."}.
  ad jsonb not null default '{}'::jsonb check (jsonb_typeof(ad) = 'object' and octet_length(ad::text) <= 4096),
  stage text not null default 'new' check (stage in ('new', 'contacted', 'booked', 'won', 'lost')),
  lost_reason text not null default '' check (char_length(lost_reason) <= 300),
  assignee uuid references public.staff (user_id) on delete set null,
  follow_up_on date,
  follow_up_note text not null default '' check (char_length(follow_up_note) <= 300),
  -- How many times they asked while this lead was open.
  enquiries integer not null default 1 check (enquiries >= 1),
  last_enquiry_at timestamptz not null default now(),
  created_by uuid references public.staff (user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- When it was won or lost.
  closed_at timestamptz,
  constraint leads_lost_needs_a_reason check ((stage = 'lost') = (lost_reason <> ''))
);

-- One open lead per person. A won or lost one stays as history, and the next enquiry starts a new lead.
create unique index leads_one_open_idx on public.leads (contact_id)
  where contact_id is not null and stage in ('new', 'contacted', 'booked');
create index leads_stage_idx on public.leads (stage, created_at desc);
create index leads_created_idx on public.leads (created_at desc);
create index leads_follow_up_idx on public.leads (follow_up_on) where follow_up_on is not null;
create index leads_phone_idx on public.leads (phone) where phone <> '';
create index leads_link_idx on public.leads (link_id) where link_id is not null;

-- What happened to a lead, and the team's notes on it.
create table public.lead_events (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.leads (id) on delete cascade,
  kind text not null check (kind in ('created', 'enquiry', 'stage', 'assigned', 'follow_up', 'note')),
  stage text check (stage in ('new', 'contacted', 'booked', 'won', 'lost')),
  body text not null default '' check (char_length(body) <= 2000),
  -- Empty when SyncNine did it.
  actor uuid references public.staff (user_id) on delete set null,
  created_at timestamptz not null default now(),
  constraint lead_events_note_has_text check (kind <> 'note' or body <> '')
);

create index lead_events_lead_idx on public.lead_events (lead_id, id desc);

-- Lead settings, on the one settings row (admins update it, as before).
alter table public.settings
  add column lead_stage_names jsonb not null
    default '{"new": "New", "contacted": "Contacted", "booked": "Booked", "won": "Won", "lost": "Lost"}'::jsonb
    check (
      jsonb_typeof(lead_stage_names) = 'object'
      and lead_stage_names ?& array['new', 'contacted', 'booked', 'won', 'lost']
      and octet_length(lead_stage_names::text) <= 1000
    ),
  -- Who gets a new lead: nobody, always one person, or the team in turn.
  add column lead_assign text not null default 'nobody' check (lead_assign in ('nobody', 'person', 'turns')),
  add column lead_assignee uuid references public.staff (user_id) on delete set null,
  -- Who takes turns. Empty means the whole team.
  add column lead_turns uuid[] not null default '{}' check (cardinality(lead_turns) <= 100),
  add column lead_last_assignee uuid references public.staff (user_id) on delete set null,
  -- Days until the first follow-up (0 is the same day). Empty sets no date.
  add column lead_follow_up_days integer default 1 check (lead_follow_up_days between 0 and 60);

-- Rules: "Save as a lead".
alter table public.rules add column save_lead boolean not null default false;

alter table public.logs drop constraint logs_area_check;
alter table public.logs add constraint logs_area_check check (area in (
  'campaign', 'messaging', 'automation', 'webhook', 'templates', 'flows', 'media', 'api', 'system', 'posting', 'connect',
  'leads'
));

-- Changes to a lead ------------------------------------------------------------------------------------------------

create or replace function public.lead_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.stage <> 'lost' then
    new.lost_reason := '';
  end if;
  if new.stage is distinct from old.stage then
    new.closed_at := case when new.stage in ('won', 'lost') then now() end;
  end if;
  -- Nobody follows up a closed lead.
  if new.stage in ('won', 'lost') then
    new.follow_up_on := null;
  end if;
  if new.follow_up_on is null then
    new.follow_up_note := '';
  end if;
  return new;
end;
$$;

create trigger leads_before_update before update on public.leads
  for each row execute function public.lead_before_update();

-- Keeps the history, and the "Lead" mark on the person's chat: on while they have an open lead.
create or replace function public.lead_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  if tg_op = 'UPDATE' then
    select s.user_id into v_actor from public.staff s where s.user_id = auth.uid();
    if new.stage is distinct from old.stage then
      insert into public.lead_events (lead_id, kind, stage, body, actor)
      values (new.id, 'stage', new.stage, new.lost_reason, v_actor);
    end if;
    if new.assignee is distinct from old.assignee then
      insert into public.lead_events (lead_id, kind, body, actor)
      values (new.id, 'assigned', coalesce((select s.name from public.staff s where s.user_id = new.assignee), ''), v_actor);
    end if;
    if v_actor is not null and new.follow_up_on is not null and new.follow_up_on is distinct from old.follow_up_on then
      insert into public.lead_events (lead_id, kind, body, actor)
      values (new.id, 'follow_up', to_char(new.follow_up_on, 'YYYY-MM-DD'), v_actor);
    end if;
  end if;

  update public.contacts c
     set is_lead = exists (
       select 1 from public.leads l where l.contact_id = c.id and l.stage in ('new', 'contacted', 'booked')
     )
   where c.id in (
     case when tg_op <> 'DELETE' then new.contact_id end,
     case when tg_op <> 'INSERT' then old.contact_id end
   );
  return null;
end;
$$;

create trigger leads_after_change after insert or update or delete on public.leads
  for each row execute function public.lead_after_change();

revoke execute on function public.lead_before_update() from public, anon, authenticated;
revoke execute on function public.lead_after_change() from public, anon, authenticated;

-- Adding a lead ------------------------------------------------------------------------------------------------------

/*
 * Adds a lead, or updates the person's open one, in one call (a webhook run may make only so many). p_lead:
 *   source       form, keyword, link, ad, chat or manual
 *   contact_id   the person, or channel + external_id (+ name, username) for someone who only commented
 *   phone        by hand: a number, matched to their WhatsApp chat when there is one
 *   link_code    the code found in a message; an unknown or switched-off code adds nothing
 *   detail, need, answers, ad, name, actor, assignee (may be empty: nobody), follow_up_on
 * Returns {"id", "created", "assignee"}, or null when nothing was added.
 */
create or replace function public.capture_lead(p_lead jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_source text := p_lead->>'source';
  v_contact uuid := nullif(p_lead->>'contact_id', '')::uuid;
  v_channel public.channel := nullif(p_lead->>'channel', '')::public.channel;
  v_external text := left(coalesce(p_lead->>'external_id', ''), 64);
  v_name text := left(btrim(coalesce(p_lead->>'name', '')), 120);
  v_username text := left(btrim(coalesce(p_lead->>'username', '')), 120);
  v_phone text := coalesce(p_lead->>'phone', '');
  v_detail text := left(btrim(coalesce(p_lead->>'detail', '')), 200);
  v_need text := left(btrim(coalesce(p_lead->>'need', '')), 500);
  v_answers jsonb := coalesce(p_lead->'answers', '{}'::jsonb);
  v_ad jsonb := coalesce(p_lead->'ad', '{}'::jsonb);
  v_actor uuid := nullif(p_lead->>'actor', '')::uuid;
  v_follow_up date := nullif(p_lead->>'follow_up_on', '')::date;
  v_link uuid;
  v_person public.contacts%rowtype;
  v_settings public.settings%rowtype;
  v_open public.leads%rowtype;
  v_assignee uuid;
  v_repeat boolean;
  v_id uuid;
begin
  if p_lead ? 'link_code' then
    select l.id, l.name into v_link, v_detail
      from public.lead_links l
     where l.code = upper(p_lead->>'link_code') and l.active;
    if v_link is null then
      return null;
    end if;
  end if;

  if v_contact is null and v_channel is not null and v_external <> '' then
    insert into public.contacts (channel, external_id, name, username)
    values (v_channel, v_external, v_name, v_username)
    on conflict (channel, external_id) do update
      set name = case when public.contacts.name = '' then excluded.name else public.contacts.name end,
          username = case when excluded.username <> '' then excluded.username else public.contacts.username end
    returning id into v_contact;
  elsif v_contact is null and v_phone <> '' then
    select c.id into v_contact from public.contacts c where c.channel = 'whatsapp' and c.external_id = v_phone;
  end if;

  if v_contact is not null then
    select * into v_person from public.contacts c where c.id = v_contact;
    if v_person.id is null then
      return null;
    end if;
    v_channel := v_person.channel;
    v_name := coalesce(nullif(v_name, ''), v_person.name);
    v_username := coalesce(nullif(v_username, ''), v_person.username);
    if v_phone = '' and v_person.channel = 'whatsapp' and v_person.external_id ~ '^[0-9]{8,15}$' then
      v_phone := v_person.external_id;
    end if;
  end if;

  -- Two messages from one person at the same moment wait for each other, so they can't make two leads.
  if v_contact is not null or v_phone <> '' then
    perform pg_advisory_xact_lock(
      hashtextextended('capture_lead|' || coalesce(nullif(v_phone, ''), v_contact::text), 0)
    );
  end if;

  select * into v_settings from public.settings where id;
  if v_follow_up is null and v_settings.lead_follow_up_days is not null then
    v_follow_up := (now() at time zone v_settings.time_zone)::date + v_settings.lead_follow_up_days;
  end if;

  select * into v_open
    from public.leads l
   where l.stage in ('new', 'contacted', 'booked')
     and (l.contact_id = v_contact or (l.contact_id is null and v_phone <> '' and l.phone = v_phone))
   order by (l.contact_id is not null) desc, l.created_at
   limit 1
   for update;

  if v_open.id is not null then
    -- Marking a chat that already has an open lead changes nothing.
    if v_source = 'chat' then
      return jsonb_build_object('id', v_open.id, 'created', false, 'assignee', v_open.assignee);
    end if;
    -- A second message within 10 minutes is the same enquiry, not a new one.
    v_repeat := v_open.last_enquiry_at < now() - interval '10 minutes' or v_source in ('form', 'manual');
    update public.leads
       set contact_id = coalesce(contact_id, v_contact),
           channel = coalesce(channel, v_channel),
           name = coalesce(nullif(name, ''), v_name),
           username = coalesce(nullif(username, ''), v_username),
           phone = coalesce(nullif(phone, ''), v_phone),
           need = coalesce(nullif(v_need, ''), need),
           answers = case when v_answers = '{}'::jsonb then answers else v_answers end,
           ad = case when ad = '{}'::jsonb then v_ad else ad end,
           link_id = coalesce(link_id, v_link),
           enquiries = enquiries + case when v_repeat then 1 else 0 end,
           last_enquiry_at = now(),
           -- They're asking now, so a follow-up planned for later moves closer. An overdue one stays overdue.
           follow_up_on = least(follow_up_on, v_follow_up)
     where id = v_open.id;
    if v_repeat then
      insert into public.lead_events (lead_id, kind, body, actor)
      values (v_open.id, 'enquiry', left(concat_ws(': ', nullif(v_detail, ''), nullif(v_need, '')), 2000), v_actor);
    end if;
    return jsonb_build_object('id', v_open.id, 'created', false, 'assignee', v_open.assignee);
  end if;

  if p_lead ? 'assignee' then
    select s.user_id into v_assignee from public.staff s where s.user_id = nullif(p_lead->>'assignee', '')::uuid;
  else
    -- Whoever already handles the person's chat keeps them.
    select v.assignee into v_assignee from public.conversations v where v.contact_id = v_contact and v.assignee is not null;
    if v_assignee is null and v_settings.lead_assign = 'person' then
      v_assignee := v_settings.lead_assignee;
    elsif v_assignee is null and v_settings.lead_assign = 'turns' then
      -- Locked, so two leads arriving together go to two people.
      select lead_last_assignee into v_settings.lead_last_assignee from public.settings where id for update;
      with people as (
        select s.user_id, row_number() over (order by s.created_at, s.user_id) as place
          from public.staff s
         where cardinality(v_settings.lead_turns) = 0 or s.user_id = any(v_settings.lead_turns)
      )
      select p.user_id into v_assignee
        from people p
       order by p.place <= coalesce((select q.place from people q where q.user_id = v_settings.lead_last_assignee), 0), p.place
       limit 1;
      update public.settings set lead_last_assignee = v_assignee where id and v_assignee is not null;
    end if;
  end if;

  insert into public.leads (
    contact_id, channel, name, username, phone, source, source_detail, link_id, need, answers, ad, assignee,
    follow_up_on, created_by
  ) values (
    v_contact, v_channel, v_name, v_username, v_phone, v_source, v_detail, v_link, v_need, v_answers, v_ad, v_assignee,
    v_follow_up, v_actor
  )
  returning id into v_id;
  insert into public.lead_events (lead_id, kind, body, actor) values (v_id, 'created', v_detail, v_actor);
  return jsonb_build_object('id', v_id, 'created', true, 'assignee', v_assignee);
end;
$$;

revoke execute on function public.capture_lead(jsonb) from public, anon, authenticated;
grant execute on function public.capture_lead(jsonb) to service_role;

-- Who may do what --------------------------------------------------------------------------------------------------

alter table public.leads enable row level security;
alter table public.lead_events enable row level security;
alter table public.lead_links enable row level security;

revoke all on table public.leads, public.lead_events, public.lead_links from anon, authenticated;
grant all on table public.leads, public.lead_events, public.lead_links to service_role;

grant select, delete on table public.leads to authenticated;
grant update (name, phone, need, stage, lost_reason, assignee, follow_up_on, follow_up_note)
  on table public.leads to authenticated;
create policy "staff read leads" on public.leads for select to authenticated using (public.is_staff());
create policy "staff update leads" on public.leads for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy "admins delete leads" on public.leads for delete to authenticated using (public.is_admin());

-- Staff add notes under their own name; the rest of the history is written by the functions above.
grant select on table public.lead_events to authenticated;
grant insert (lead_id, kind, body, actor) on table public.lead_events to authenticated;
create policy "staff read lead events" on public.lead_events for select to authenticated using (public.is_staff());
create policy "staff add notes" on public.lead_events for insert to authenticated
  with check (public.is_staff() and kind = 'note' and actor = auth.uid());

grant select, insert, update, delete on table public.lead_links to authenticated;
create policy "staff read lead links" on public.lead_links for select to authenticated using (public.is_staff());
create policy "admins manage lead links" on public.lead_links for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- People already marked as leads in their chat become leads, dated from when they first wrote. -----------------------

with marked as (
  insert into public.leads (contact_id, channel, name, username, phone, source, assignee, created_at, last_enquiry_at)
  select c.id, c.channel, c.name, c.username,
         case when c.channel = 'whatsapp' and c.external_id ~ '^[0-9]{8,15}$' then c.external_id else '' end,
         'chat', v.assignee, c.created_at, coalesce(v.last_customer_at, c.created_at)
    from public.contacts c
    left join public.conversations v on v.contact_id = c.id
   where c.is_lead
  returning id, created_at
)
insert into public.lead_events (lead_id, kind, created_at) select id, 'created', created_at from marked;
