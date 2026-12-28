import { randomInt, randomUUID } from "node:crypto";
import { seal } from "../src/lib/crypto";
import { hashPassword } from "../src/lib/db/password";

/** A business with some months of made-up work in it, as the rows its database keeps (src/lib/db/schema.ts). */
type Row = Record<string, string | number | null>;

export const encryptionKey = Buffer.alloc(32, 1).toString("base64");
/** As Meta makes them: 32 letters and numbers. */
export const appSecret = "0123456789abcdef0123456789abcdef";
export const verifyToken = "made-for-tests-verify";
export const password = "made for tests";
const passwordHash = hashPassword(password);

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const count = <T>(most: number, make: (n: number) => T) => Array.from({ length: most }, (_, index) => make(index + 1));
const pick = <T>(list: T[], n: number) => list[n % list.length] as T;

/** Each business has numbers of its own at Meta, so tests that run at the same moment can tell their calls apart. */
export function numbers() {
  const own = String(randomInt(1, 1_000_000)).padStart(6, "0");
  const id = (kind: number) => `${kind}00000000${own}`;
  return { own, phone: id(2), account: id(3), page: id(4), instagram: id(5) };
}
export type Numbers = ReturnType<typeof numbers>;

const people = (own: string) => ({
  owner: { user_id: randomUUID(), name: "Owner", email: `owner${own}@example.com` },
  agent: { user_id: randomUUID(), name: "Agent", email: `agent${own}@example.com` }
});

export async function sampleBusiness(ids: Numbers) {
  const start = Date.now();
  const at = (before: number) => new Date(start - before).toISOString();
  const date = (days: number) => new Date(start + days * day + 5.5 * hour).toISOString().slice(0, 10);
  const { owner, agent } = people(ids.own);
  const files: string[] = [];
  const file = () => {
    const path = `uploads/2026-12/${randomUUID()}.png`;
    files.push(path);
    return JSON.stringify([{ path, mime: "image/png" }]);
  };

  const contacts = [
    ...count(260, (n) => ({ n, channel: "whatsapp", external_id: String(919_800_000_000 + n), name: `Customer ${n}` })),
    ...["instagram", "facebook"].flatMap((channel) =>
      count(12, (n) => ({ n, channel, external_id: `70000${n}`, name: `Customer ${300 + n}` }))
    )
  ].map((contact) => ({ ...contact, id: randomUUID(), username: contact.channel === "whatsapp" ? "" : "customer" }));
  const asked = [
    "What is the price for two people?",
    "Can I book for Friday evening?",
    "Thank you!",
    "Do you deliver?"
  ];
  const conversations = contacts.map(({ n, id, channel }) => ({
    id: randomUUID(),
    channel,
    contact_id: id,
    status: n % 9 === 0 ? "resolved" : n % 5 === 0 ? "pending" : "open",
    assignee: n % 3 === 0 ? owner.user_id : n % 4 === 0 ? agent.user_id : null,
    unread: n === 2 || n === 4 ? 2 : 0,
    last_customer_at: at(n * n * 40_000),
    last_message_at: at(n * n * 40_000),
    last_preview: pick(asked, n)
  }));
  const messages = conversations.flatMap((chat, index) =>
    count(index === 0 ? 420 : 5, (m) => ({
      id: randomUUID(),
      conversation_id: chat.id,
      direction: m % 2 ? "in" : "out",
      sender: m % 2 ? "customer" : "team",
      body: m === 1 ? chat.last_preview : m % 2 ? `Message ${m} from the customer` : `Reply ${m} from the team`,
      status: m % 2 ? "received" : "read",
      sent_by: m % 2 ? null : owner.user_id,
      created_at: new Date(Date.parse(chat.last_message_at) - (m - 1) * 7 * minute).toISOString()
    }))
  );

  const template = (meta_id: string, name: string, category: string, status: string, body: object) => ({
    id: randomUUID(),
    meta_id,
    name,
    language: "en",
    category,
    status,
    components: JSON.stringify([{ type: "BODY", ...body }])
  });
  const offer = template("501", "winter_offer", "MARKETING", "APPROVED", {
    text: "Hi {{1}}, our winter menu starts on {{2}}.",
    example: { body_text: [["Customer", "Friday"]] }
  });
  const reminder = template("502", "booking_reminder", "UTILITY", "APPROVED", {
    text: "A reminder of your booking tomorrow."
  });
  const waiting = template("503", "new_year", "MARKETING", "PENDING", { text: "Happy New Year from all of us." });

  const campaign = (name: string, before: number, more: Row & { status: string }) => ({
    id: randomUUID(),
    name,
    template_id: offer.id,
    variables: JSON.stringify({ 1: { column: "__name" }, 2: { text: "Friday" } }),
    send_at: at(before),
    created_by: owner.user_id,
    created_at: at(before),
    ...more
  });
  const campaigns = [
    campaign("Winter menu", 20 * minute, {
      status: "sending",
      hold_until: at(-3 * hour),
      hold_reason: "Meta didn't answer in time.",
      holds: 3,
      held_since: at(18 * minute)
    }),
    campaign("Weekend offer", 2 * day, {
      status: "paused",
      hold_reason: "WhatsApp's payment method needs attention.",
      holds: 26,
      held_since: at(26 * hour)
    }),
    campaign("Booking reminders", 4 * day, { template_id: reminder.id, status: "done", finished_at: at(4 * day) })
  ];
  const recipients = campaigns.flatMap(({ id, status }) =>
    count(90, (n) => {
      const failed = status === "done" && n % 10 === 0;
      const gone = status === "done" || n <= 30;
      return {
        campaign_id: id,
        phone: String(919_800_000_000 + n),
        name: `Customer ${n}`,
        status: failed ? "failed" : gone ? "delivered" : "pending",
        meta_id: gone ? `wamid.${randomUUID()}` : null,
        sent_at: gone ? at(4 * day) : null,
        error: failed ? "This number isn't on WhatsApp." : ""
      };
    })
  );

  const rule = (
    channel: string,
    trigger: string,
    name: string,
    keywords: string[],
    action: string,
    texts: string[]
  ) => ({
    id: randomUUID(),
    channel,
    trigger,
    name,
    keywords: JSON.stringify(keywords),
    action,
    reply: texts[0] ?? "",
    private_reply: texts[1] ?? "",
    save_lead: 1,
    position: 1
  });
  const link = (name: string, code: string, message: string) => ({
    id: randomUUID(),
    name,
    code,
    message,
    created_by: owner.user_id
  });
  const bio = link("Instagram bio", "K7P2M", "Hi, I'd like to know more.");
  const leads = contacts.slice(0, 24).map((contact) => {
    const { n } = contact;
    const stage = pick(["new", "contacted", "new", "booked", "won", "lost"], n);
    const closed = stage === "won" || stage === "lost";
    return {
      id: randomUUID(),
      contact_id: contact.id,
      channel: "whatsapp",
      name: contact.name,
      phone: contact.external_id,
      source: pick(["keyword", "form", "link", "chat", "ad"], n),
      source_detail: pick(["Price question", "Table booking", "Instagram bio", "", "Winter offer ad"], n),
      link_id: n % 5 === 2 ? bio.id : null,
      need: pick(
        ["Price for two people", "Table for Friday evening", "Birthday dinner for ten", "Asked about delivery"],
        n
      ),
      stage,
      lost_reason: stage === "lost" ? "Too far away" : "",
      assignee: n % 2 ? agent.user_id : owner.user_id,
      follow_up_on: closed ? null : date((n % 6) - 2),
      created_at: at(n * 5 * hour),
      last_enquiry_at: at(n * 5 * hour),
      closed_at: closed ? at(n * 2 * hour) : null
    };
  });
  const post = (channel: string, kind: string, caption: string, status: string, more: Row) => ({
    id: randomUUID(),
    group_id: randomUUID(),
    channel,
    kind,
    caption,
    media: kind === "text" ? "[]" : file(),
    status,
    created_by: owner.user_id,
    ...more
  });
  const connection = (kind: string, details: object) => ({ kind, connected: 1, details: JSON.stringify(details) });
  const secret = async (kind: string, values: object) => ({
    kind,
    sealed: await seal(values as Record<string, string>, encryptionKey, kind)
  });

  const tables: Record<string, Row[]> = {
    accounts: [owner, agent].map(({ user_id, email }) => ({ user_id, email, password: passwordHash })),
    staff: [
      { user_id: owner.user_id, name: owner.name, role: "owner", created_at: at(90 * day) },
      { user_id: agent.user_id, name: agent.name, role: "agent", created_at: at(60 * day) }
    ],
    connections: [
      connection("meta_app", { appId: "100000000000001" }),
      connection("whatsapp", {
        phoneNumberId: ids.phone,
        wabaId: ids.account,
        displayPhone: "+91 98000 00000",
        verifiedName: "Sample Business",
        quality: "GREEN",
        subscribed: true
      }),
      connection("facebook", {
        pageId: ids.page,
        pageName: "Sample Business",
        permissions: ["pages_messaging", "pages_manage_posts", "pages_manage_engagement"],
        subscribed: true
      }),
      connection("instagram", {
        userId: ids.instagram,
        username: "sample_business",
        login: "facebook",
        pageId: ids.page,
        subscribed: true
      })
    ],
    connection_secrets: [
      await secret("meta_app", { appSecret, verifyToken }),
      await secret("whatsapp", { accessToken: "made-for-tests-token" }),
      await secret("facebook", { pageToken: "made-for-tests-token" }),
      await secret("instagram", { accessToken: "made-for-tests-token" })
    ],
    settings: [
      { id: 1, business_name: "Sample Business", lead_assign: "turns", last_webhook_at: at(0), last_tick_at: at(0) }
    ],
    contacts: contacts.map(({ n: _, ...contact }) => ({ ...contact, created_at: at(80 * day), opted_in: 1 })),
    conversations,
    messages,
    templates: [offer, reminder, waiting],
    flows: [
      {
        id: randomUUID(),
        meta_id: "601",
        name: "Table booking",
        category: "APPOINTMENT_BOOKING",
        status: "PUBLISHED",
        screens: JSON.stringify([
          {
            title: "Book a table",
            intro: "Tell us when.",
            button: "Send",
            fields: [
              { label: "Date", type: "date", required: true, options: [] },
              { label: "People", type: "number", required: true, options: [] }
            ]
          }
        ])
      }
    ],
    campaigns,
    campaign_recipients: recipients,
    rules: [
      rule("whatsapp", "message", "Price question", ["price", "cost", "rate"], "text", [
        "Our set menu is on the link in this chat."
      ]),
      rule("instagram", "comment", "Price comment", ["price", "much"], "reply", [
        "We sent you a message.",
        "Here is our menu."
      ]),
      rule("facebook", "comment", "Booking comment", ["book", "table"], "reply", [
        "We sent you a message.",
        "Which day suits you?"
      ])
    ],
    rule_log: count(80, (n) => ({
      rule_name: "Price question",
      channel: "whatsapp",
      outcome: "sent",
      detail: "Replied to a message.",
      created_at: at((80 - n) * 40 * minute)
    })),
    posts: [
      post("instagram", "photo", "New winter menu, out this Friday", "published", {
        publish_at: at(5 * hour),
        published_at: at(5 * hour),
        permalink: "https://www.instagram.com/",
        meta_id: "17900000000000001",
        collaborators: JSON.stringify(["brand_one", "brand_two"]),
        paid_partnership: 1
      }),
      post("instagram", "photo", "Open till 11 pm this weekend", "scheduled", { publish_at: at(-2 * day) }),
      post("facebook", "text", "Bookings for New Year are open", "scheduled", { publish_at: at(-3 * day) }),
      post("instagram", "photo", "Behind the kitchen door", "draft", {})
    ],
    comments: ["instagram", "facebook"].flatMap((channel) =>
      count(40, (n) => ({
        id: randomUUID(),
        channel,
        post_meta_id: "17900000000000001",
        meta_id: `${channel}${ids.own}${n}`,
        author_id: `90${n}`,
        author_name: `Customer ${20 + n}`,
        body: pick(["How much is the set menu?", "Do you take bookings for ten?", "Looks great!"], n),
        created_at: at(n * 50 * minute)
      }))
    ),
    logs: count(400, (n) => ({
      area: pick(["messaging", "automation", "campaign", "leads"], n),
      channel: "whatsapp",
      level: n % 4 === 2 ? "error" : "info",
      body: pick(
        [
          "A reply was sent.",
          'Rule "Price question" replied.',
          'Campaign "Winter menu" is on hold.',
          "A lead was added."
        ],
        n
      ),
      created_at: at((400 - n) * 9 * minute)
    })),
    lead_links: [bio, link("Table cards", "Q2W3E", "Hi, I'd like to book a table.")],
    leads,
    lead_events: [
      ...leads.map((lead) => ({ lead_id: lead.id, kind: "created", body: lead.source_detail, actor: null })),
      ...leads.slice(0, 3).map(({ id }) => ({
        lead_id: id,
        kind: "note",
        body: "Called back, wants Friday evening.",
        actor: owner.user_id
      }))
    ]
  };
  return { tables, files, owner, agent };
}
