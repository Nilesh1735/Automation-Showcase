import { Paperclip } from "lucide-react";
import Link from "next/link";
import { chatFlowAction, chatTemplateAction, updateChatAction } from "@/app/actions/inbox";
import { ActionForm } from "@/components/ActionForm";
import { ChatLog, type LogMessage } from "@/components/inbox/ChatLog";
import { InstantReplies } from "@/components/inbox/InstantReplies";
import { ReplyForm } from "@/components/inbox/ReplyForm";
import { LinkBusy } from "@/components/LinkBusy";
import { LiveRefresh } from "@/components/LiveRefresh";
import { MediaPicker } from "@/components/MediaPicker";
import { TemplateFields } from "@/components/TemplateFields";
import { Empty, MoreLink, Notice, Pill, param, ViewHead, when } from "@/components/ui";
import { listSteps, mustAnswer } from "@/lib/answers";
import { type Channel, channelNames, isReplyDue, replyWindow, safeSearch } from "@/lib/domain";
import { isUuid } from "@/lib/forms";
import { openStages } from "@/lib/leads";
import { getSettings } from "@/lib/settings";
import { requireStaff } from "@/lib/staff";
import { staffClient } from "@/lib/supabase/server";
import { templateOptions } from "@/lib/template-options";

const heads: Record<Channel, { title: string; text: string; path: string; settings: string }> = {
  whatsapp: {
    title: "Live chat",
    text: "Every WhatsApp chat in one list, with who is handling each one.",
    path: "/whatsapp/chat",
    settings: "/whatsapp/setup"
  },
  instagram: {
    title: "Direct messages",
    text: "Instagram messages, including private replies to comments.",
    path: "/instagram/messages",
    settings: "/instagram/settings"
  },
  facebook: {
    title: "Messages",
    text: "Messenger chats from your Facebook Page.",
    path: "/facebook/messages",
    settings: "/facebook/settings"
  }
};

const statusNames = { open: "Open", pending: "Waiting on customer", resolved: "Resolved" } as const;
type Status = keyof typeof statusNames;

type ContactRow = {
  id: string;
  external_id: string;
  name: string;
  username: string;
  opted_in: boolean;
  opted_out: boolean;
  is_lead: boolean;
};
/** How many chats and messages each "Show older" adds. Supabase answers at most 1,000 rows. */
const chatStep = 100;
const messageStep = 150;

type ConversationRow = {
  id: string;
  status: Status;
  unread: number;
  assignee: string | null;
  last_customer_at: string | null;
  last_message_at: string;
  last_preview: string;
  contacts: ContactRow;
};

const nameOf = (contact: ContactRow, channel: Channel) =>
  contact.name ||
  (contact.username ? `@${contact.username}` : channel === "whatsapp" ? `+${contact.external_id}` : "Customer");

/** One channel's inbox: the chat list with filters, the open chat and the ways to reply. */
export async function InboxPage({
  channel,
  searchParams
}: {
  channel: Channel;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const [staff, settings, supabase] = await Promise.all([requireStaff(), getSettings(), staffClient()]);
  const now = new Date();
  const head = heads[channel];
  const status = (param(query.status) in statusNames ? param(query.status) : "all") as Status | "all";
  const search = safeSearch(param(query.q));
  const selectedId = param(query.c);
  const chatSteps = listSteps(param(query.more), 10);
  const chatLimit = chatSteps * chatStep;
  const messageSteps = listSteps(param(query.older), 6);
  const messageLimit = messageSteps * messageStep;

  let listQuery = supabase
    .from("conversations")
    .select(
      "id, status, unread, assignee, last_customer_at, last_message_at, last_preview, contacts!inner(id, external_id, name, username, opted_in, opted_out, is_lead)"
    )
    .eq("channel", channel)
    .order("last_message_at", { ascending: false })
    .limit(chatLimit);
  if (status !== "all") listQuery = listQuery.eq("status", status);
  if (search) {
    listQuery = listQuery.or(`name.ilike.%${search}%,username.ilike.%${search}%,external_id.ilike.%${search}%`, {
      referencedTable: "contacts"
    });
  }
  const countFor = (value: Status | "all") => {
    const base = supabase.from("conversations").select("id", { count: "exact", head: true }).eq("channel", channel);
    return value === "all" ? base : base.eq("status", value);
  };
  const [{ data: rows, error }, all, open, pending, resolved, { data: team }, { data: connection }] = await Promise.all(
    [
      listQuery,
      countFor("all"),
      countFor("open"),
      countFor("pending"),
      countFor("resolved"),
      supabase.from("staff").select("user_id, name").order("name"),
      supabase.from("connections").select("connected").eq("kind", channel).maybeSingle()
    ]
  );
  mustAnswer({ error });
  const counts = {
    all: all.count ?? 0,
    open: open.count ?? 0,
    pending: pending.count ?? 0,
    resolved: resolved.count ?? 0
  };
  const list = (rows ?? []) as unknown as ConversationRow[];
  let active = list.find((item) => item.id === selectedId) ?? null;
  if (!active && isUuid(selectedId)) {
    const { data } = await supabase
      .from("conversations")
      .select(
        "id, status, unread, assignee, last_customer_at, last_message_at, last_preview, contacts!inner(id, external_id, name, username, opted_in, opted_out, is_lead)"
      )
      .eq("channel", channel)
      .eq("id", selectedId)
      .maybeSingle();
    active = (data as unknown as ConversationRow | null) ?? null;
  }
  active ??= list[0] ?? null;
  const connected = Boolean(connection?.connected);

  const href = (change: Record<string, string>) => {
    const next = new URLSearchParams();
    const merged = {
      status: status === "all" ? "" : status,
      q: search,
      c: active?.id ?? "",
      more: chatSteps > 1 ? String(chatSteps) : "",
      ...change
    };
    for (const [key, value] of Object.entries(merged)) if (value) next.set(key, value);
    const text = next.toString();
    return text ? `${head.path}?${text}` : head.path;
  };

  let messages: LogMessage[] = [];
  let lastFromCustomer = false;
  let olderMessages = false;
  let openLead = "";
  const extras: { templates: ReturnType<typeof templateOptions>; flows: { id: string; name: string }[] } = {
    templates: [],
    flows: []
  };
  if (active) {
    const [{ data: messageRows, error: messagesError }, templates, flows, { data: lead }] = await Promise.all([
      supabase
        .from("messages")
        .select("id, direction, sender, kind, body, media, note, status, error, created_at")
        .eq("conversation_id", active.id)
        .order("created_at", { ascending: false })
        .limit(messageLimit),
      channel === "whatsapp"
        ? supabase
            .from("templates")
            .select("id, name, language, category, status, components")
            .eq("status", "APPROVED")
            .order("name")
        : Promise.resolve({ data: [] }),
      channel === "whatsapp"
        ? supabase.from("flows").select("id, name").eq("status", "PUBLISHED").order("name")
        : Promise.resolve({ data: [] }),
      supabase
        .from("leads")
        .select("id")
        .eq("contact_id", active.contacts.id)
        .in("stage", [...openStages])
        .maybeSingle()
    ]);
    mustAnswer({ error: messagesError });
    olderMessages = (messageRows ?? []).length >= messageLimit;
    openLead = lead?.id ?? "";
    extras.templates = templateOptions(templates.data ?? []);
    extras.flows = flows.data ?? [];
    const name = nameOf(active.contacts, channel);
    const ordered = [...(messageRows ?? [])].reverse();
    lastFromCustomer = ordered.at(-1)?.direction === "in";
    messages = ordered.map((row) => {
      const media = row.media as { path?: string; mime?: string; name?: string } | null;
      const mime = media?.mime ?? "";
      return {
        id: row.id,
        who:
          row.direction === "in"
            ? name
            : row.sender === "team"
              ? "Team"
              : row.sender === "campaign"
                ? "Campaign"
                : "Auto-reply",
        side: row.direction === "in" ? "customer" : row.sender === "team" ? "team" : "auto",
        body: row.body,
        at: row.created_at,
        time: when(row.created_at, settings.time_zone, now),
        note: row.note,
        failed: row.status === "failed" ? row.error || "Meta didn't accept it." : "",
        status: row.status,
        media: media?.path
          ? {
              href: `/api/media?path=${encodeURIComponent(media.path)}`,
              kind: mime.startsWith("image/")
                ? "image"
                : mime.startsWith("video/")
                  ? "video"
                  : mime.startsWith("audio/")
                    ? "audio"
                    : "file",
              name: media.name ?? ""
            }
          : null
      };
    });
  }

  const reply = active ? replyWindow(channel, active.last_customer_at, now) : null;
  const name = active ? nameOf(active.contacts, channel) : "";
  const canAdmin = staff.role !== "agent";

  return (
    <div className="anc-social-view">
      <LiveRefresh scope="inbox" />
      <ViewHead title={head.title} text={head.text} />
      {param(query.reason) === "admins-only" && <Notice>That page is for owners and admins. Ask one of them.</Notice>}
      {param(query.reason) === "owner-only" && <Notice>That page is for the owner.</Notice>}
      {!connected && (
        <Notice href={head.settings} link={canAdmin ? "Open the settings" : undefined}>
          {channelNames[channel]} isn&apos;t connected, so replies can&apos;t go out.
          {canAdmin ? "" : " Ask an admin to connect it."}
        </Notice>
      )}
      <div className="anc-inbox">
        <div className="anc-social-list">
          <search>
            <form className="anc-fields" action={head.path} method="get">
              <label htmlFor={`${channel}-search`}>Search chats</label>
              <div className="anc-inline-field">
                <input
                  id={`${channel}-search`}
                  type="search"
                  name="q"
                  defaultValue={search}
                  placeholder="Name, username or number"
                />
                {status !== "all" && <input type="hidden" name="status" value={status} />}
                <button type="submit" className="anc-button anc-button-small anc-button-ghost">
                  Search
                </button>
              </div>
            </form>
          </search>
          <nav className="anc-filters" aria-label="Show chats">
            {(["all", "open", "pending", "resolved"] as const).map((id) => (
              <Link
                key={id}
                className="anc-chip"
                href={href({ status: id === "all" ? "" : id, c: "", more: "" })}
                aria-current={status === id ? "page" : undefined}
              >
                {id === "all" ? "All" : id === "pending" ? "Waiting" : statusNames[id]} ({counts[id]})
              </Link>
            ))}
          </nav>
          {list.length === 0 ? (
            <Empty>
              {search || status !== "all"
                ? "No chats match."
                : "No chats yet. They appear here when customers write in."}
            </Empty>
          ) : (
            <ul className="anc-inbox-list" aria-label={`${channelNames[channel]} chats`}>
              {list.map((item) => {
                const due =
                  item.status === "open" &&
                  item.last_customer_at === item.last_message_at &&
                  isReplyDue(true, item.last_message_at, settings.reply_within_minutes, now);
                return (
                  <li key={item.id}>
                    <Link
                      href={href({ c: item.id })}
                      aria-current={item.id === active?.id ? "true" : undefined}
                      scroll={false}
                    >
                      <span className="anc-inbox-row">
                        <strong>{nameOf(item.contacts, channel)}</strong>
                        <span className="anc-inbox-time">{when(item.last_message_at, settings.time_zone, now)}</span>
                      </span>
                      <span className="anc-inbox-preview">{item.last_preview || "No messages yet"}</span>
                      <span className="anc-lead-tags">
                        {item.unread > 0 && <Pill tone="ink">{item.unread} unread</Pill>}
                        {due && <Pill tone="red">Reply due</Pill>}
                        {item.status !== "open" && <Pill>{statusNames[item.status]}</Pill>}
                        {item.contacts.is_lead && <Pill>Lead</Pill>}
                        {item.contacts.opted_out && <Pill tone="red">Opted out</Pill>}
                      </span>
                      <LinkBusy />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {list.length >= chatLimit &&
            (chatSteps < 10 ? (
              <MoreLink href={href({ more: String(chatSteps + 1) })}>Show older chats</MoreLink>
            ) : (
              <p className="anc-field-help">Showing the newest {chatLimit}. Search to find older ones.</p>
            ))}
        </div>
        {active && reply && (
          // The key starts the log and the reply box afresh for each chat, so neither needs one of its own.
          <InstantReplies key={active.id}>
            <div className="anc-sample anc-inbox-chat">
              <div className="anc-chat-head">
                <div>
                  <h2>{name}</h2>
                  <p>
                    {channel === "whatsapp"
                      ? `+${active.contacts.external_id}`
                      : active.contacts.username
                        ? `@${active.contacts.username}`
                        : channelNames[channel]}
                    {active.contacts.opted_out ? ". Replied STOP." : ""}
                  </p>
                </div>
                <ActionForm
                  action={updateChatAction}
                  className="anc-chat-controls anc-fields"
                  submit="Save"
                  buttonClass="anc-button anc-button-small anc-button-ghost"
                >
                  <input type="hidden" name="conversation" value={active.id} />
                  <input type="hidden" name="contact" value={active.contacts.id} />
                  <div>
                    <label htmlFor={`${channel}-status`}>Status</label>
                    <select
                      id={`${channel}-status`}
                      name="status"
                      defaultValue={active.status}
                      key={`${active.id}-status-${active.status}`}
                    >
                      {(Object.keys(statusNames) as Status[]).map((id) => (
                        <option key={id} value={id}>
                          {statusNames[id]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`${channel}-assignee`}>Handled by</label>
                    <select
                      id={`${channel}-assignee`}
                      name="assignee"
                      defaultValue={active.assignee ?? ""}
                      key={`${active.id}-assignee-${active.assignee ?? ""}`}
                    >
                      <option value="">Nobody yet</option>
                      {(team ?? []).map((member) => (
                        <option key={member.user_id} value={member.user_id}>
                          {member.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {openLead ? (
                    <Link className="anc-button anc-button-small anc-button-ghost" href={`/leads/${openLead}`}>
                      Open the lead
                    </Link>
                  ) : (
                    <label className="anc-check" htmlFor={`${channel}-lead`}>
                      <input id={`${channel}-lead`} type="checkbox" name="lead" key={`${active.id}-lead`} />
                      <span>Lead</span>
                    </label>
                  )}
                </ActionForm>
              </div>
              {reply.state === "open" && (
                <p className="anc-chat-info">
                  Free replies until {when(reply.closesAt.toISOString(), settings.time_zone, now)}.
                </p>
              )}
              {reply.state === "human-agent" && (
                <p className="anc-chat-info">
                  More than 24 hours since {name}&apos;s last message. Replies go as human agent messages until{" "}
                  {when(reply.closesAt.toISOString(), settings.time_zone, now)}. Meta must have approved Human Agent for
                  the app.
                </p>
              )}
              {olderMessages && (
                <p className="anc-chat-info">
                  {messageSteps < 6 ? (
                    <Link className="anc-inline-link" href={href({ older: String(messageSteps + 1) })} scroll={false}>
                      Show earlier messages
                    </Link>
                  ) : (
                    `Showing the last ${messageLimit} messages.`
                  )}
                </p>
              )}
              <ChatLog conversationId={active.id} unread={active.unread} name={name} messages={messages} />
              {lastFromCustomer && active.status === "open" && <p className="anc-field-help">Waiting for a reply.</p>}
              {reply.state === "open" || reply.state === "human-agent" ? (
                <ReplyForm
                  conversationId={active.id}
                  id={`${channel}-reply`}
                  name={name}
                  max={channel === "whatsapp" ? 4096 : 1000}
                  disabled={!connected || active.contacts.opted_out}
                >
                  {channel === "whatsapp" && (
                    <details className="anc-customer-test">
                      <summary>
                        <Paperclip size={14} aria-hidden="true" /> Attach a file
                      </summary>
                      <MediaPicker
                        max={1}
                        label="Photo, video, audio or PDF"
                        accept="image/jpeg,image/png,video/mp4,audio/ogg,audio/mpeg,audio/aac,audio/mp4,application/pdf"
                        help="The message box becomes its caption. WhatsApp takes photos up to 5 MB and videos up to 16 MB."
                      />
                    </details>
                  )}
                </ReplyForm>
              ) : reply.state === "closed" ? (
                <p className="anc-chat-info">
                  {active.last_customer_at
                    ? `More than 7 days since ${name}'s last message, so Meta won't deliver a reply. They need to write again.`
                    : `${name} hasn't written yet, so Meta won't deliver a message.`}
                </p>
              ) : null}
              {channel === "whatsapp" && reply.state === "template-only" && (
                <>
                  <p className="anc-chat-info">
                    {active.last_customer_at
                      ? `More than 24 hours since ${name}'s last message`
                      : `${name} hasn't written yet`}
                    , so WhatsApp allows only an approved template.
                  </p>
                  {extras.templates.length > 0 ? (
                    <ActionForm
                      action={chatTemplateAction}
                      className="anc-chat-form anc-template-send anc-fields"
                      submit="Send the template"
                      busy="Sending..."
                    >
                      <input type="hidden" name="conversation" value={active.id} />
                      <TemplateFields templates={extras.templates} />
                    </ActionForm>
                  ) : (
                    <Notice href="/whatsapp/templates" link={canAdmin ? "Open templates" : undefined}>
                      No approved templates yet.
                    </Notice>
                  )}
                </>
              )}
              {channel === "whatsapp" && reply.state === "open" && extras.flows.length > 0 && (
                <details className="anc-customer-test">
                  <summary>Send a form (WhatsApp Flow)</summary>
                  <ActionForm action={chatFlowAction} submit="Send the form" busy="Sending...">
                    <input type="hidden" name="conversation" value={active.id} />
                    <label htmlFor="chat-flow">Form</label>
                    <select id="chat-flow" name="flow">
                      {extras.flows.map((flow) => (
                        <option key={flow.id} value={flow.id}>
                          {flow.name}
                        </option>
                      ))}
                    </select>
                    <label htmlFor="chat-flow-body">Message</label>
                    <input
                      id="chat-flow-body"
                      name="body"
                      maxLength={1024}
                      placeholder="Please fill in this short form."
                    />
                    <label htmlFor="chat-flow-cta">Button</label>
                    <input id="chat-flow-cta" name="cta" maxLength={30} placeholder="Open form" />
                  </ActionForm>
                </details>
              )}
            </div>
          </InstantReplies>
        )}
      </div>
    </div>
  );
}
