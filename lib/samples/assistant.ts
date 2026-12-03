import { cleanText, isRecord, makeId, minutesAgo } from "@/lib/samples/common";

/**
 * The service chat assistant sample. It has no AI model: it matches simple phrases against the approved answers
 * below, and hands the chat to the team when nothing matches or the visitor asks for a person.
 */

export type Faq = { id: string; question: string; answer: string; phrases: string[] };
export type AssistantSettings = { greeting: string; teamHours: string; handoverMessage: string };
export type ChatMessage = { id: string; from: "visitor" | "assistant" | "team"; text: string; at: string };
export type Chat = {
  id: string;
  customer: string;
  /** "assistant" while the assistant is answering; "team" once the chat is handed over. */
  status: "assistant" | "team";
  messages: ChatMessage[];
  updatedAt: string;
};
export type AssistantData = { version: 1; faqs: Faq[]; settings: AssistantSettings; chats: Chat[] };

/** The visitor's own chat in the inbox. */
export const visitorChatId = "your-chat";

const defaultFaqs: Omit<Faq, "id">[] = [
  {
    question: "When are you open?",
    answer: "The team takes bookings and makes visits Monday to Saturday, 9 am to 7 pm. You can message here any time.",
    phrases: ["open", "opening", "hours", "timing", "timings", "close", "closing", "sunday", "working days"]
  },
  {
    question: "Which areas do you cover?",
    answer:
      "Visits cover the North, South, East and Central zones. Not sure which zone you're in? Ask for a person and the team will confirm.",
    phrases: ["area", "areas", "cover", "location", "zone", "near me", "come to", "serve"]
  },
  {
    question: "How do I book a visit?",
    answer: "Send your area, what needs fixing and a time that suits you. The team confirms the slot here before anyone sets out.",
    phrases: ["book", "booking", "appointment", "schedule", "slot", "visit"]
  },
  {
    question: "What happens on a visit?",
    answer: "The technician checks the problem first and explains what needs doing. Work starts only after you agree to it.",
    phrases: ["what happens", "expect", "technician", "inspection", "on a visit"]
  },
  {
    question: "How can I pay?",
    answer: "You can pay by UPI, card or cash once the work is done.",
    phrases: ["pay", "payment", "upi", "card", "cash"]
  },
  {
    question: "How much will it cost?",
    answer: "It depends on the job, so the technician confirms the cost on the visit before starting any work.",
    phrases: ["price", "prices", "cost", "charge", "charges", "rate", "rates", "quote", "how much", "fee"]
  },
  {
    question: "Do you service ACs?",
    answer: "Yes, split and window ACs. A service cleans the filters, coils and drain line and checks the cooling.",
    phrases: ["ac service", "service my ac", "servicing", "ac cleaning", "filter", "filters"]
  },
  {
    question: "My AC isn't cooling. What should I do?",
    answer: "Book a visit and mention that it isn't cooling, so the technician brings the right tools. If it's urgent, ask for a person.",
    phrases: ["not cooling", "isn't cooling", "no cooling", "warm air", "cooling", "ac not working", "ac stopped"]
  },
  {
    question: "What else do you repair?",
    answer:
      "Fans, wiring and switches, taps and leaks, and geysers. For anything else, ask for a person and the team will tell you if they can help.",
    phrases: ["repair", "fix", "fan", "wiring", "switch", "plumbing", "tap", "leak", "geyser"]
  },
  {
    question: "Can someone come today?",
    answer: "Same-day visits depend on the team's schedule. Ask for a person and they'll tell you the earliest slot.",
    phrases: ["today", "urgent", "emergency", "same day", "right now", "asap", "immediately"]
  },
  {
    question: "Can I change or cancel my visit?",
    answer: "Yes. Send the new time you'd like, or say cancel, and the team confirms it here.",
    phrases: ["reschedule", "cancel", "change my visit", "postpone", "another time", "different time"]
  },
  {
    question: "Do you bring spare parts?",
    answer: "Technicians carry common parts. If a part has to be ordered, they tell you before fitting it.",
    phrases: ["part", "parts", "spare", "spares", "replacement"]
  }
];

/** Phrases that always hand the chat to the team. */
export const handoverPhrases = [
  "talk to a person",
  "speak to a person",
  "a person",
  "real person",
  "human",
  "agent",
  "call me",
  "talk to the team",
  "speak to the team",
  "representative"
];

export const defaultSettings: AssistantSettings = {
  greeting: "Hi, I answer common questions about home repairs and AC service. Ask me something, or ask for a person.",
  teamHours: "Monday to Saturday, 9 am to 7 pm",
  handoverMessage: "I've passed this chat to the team. Someone will reply here during working hours."
};

/** Lower case, punctuation turned into spaces, single spaces, padded so phrases match whole words only. */
export function normalise(text: string) {
  return ` ${text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

function containsPhrase(normalisedText: string, phrase: string) {
  const target = normalise(phrase);
  return target.trim().length > 0 && normalisedText.includes(target);
}

export function wantsPerson(text: string) {
  const normalised = normalise(text);
  return handoverPhrases.some((phrase) => containsPhrase(normalised, phrase));
}

/** The approved answer whose phrases best match the text: longer phrases count for more. Null when none match. */
export function matchFaq(text: string, faqs: Faq[]): Faq | null {
  const normalised = normalise(text);
  let best: Faq | null = null;
  let bestScore = 0;
  for (const faq of faqs) {
    let score = 0;
    for (const phrase of faq.phrases) {
      if (containsPhrase(normalised, phrase)) score += normalise(phrase).trim().split(" ").length;
    }
    // A visitor tapping a quick reply sends the question itself.
    if (normalise(faq.question) === normalised) score += 100;
    if (score > bestScore) {
      best = faq;
      bestScore = score;
    }
  }
  return best;
}

export type Reply = { kind: "answer"; faq: Faq } | { kind: "handover"; reason: "asked" | "no-match" };

export function replyTo(text: string, faqs: Faq[]): Reply {
  if (wantsPerson(text)) return { kind: "handover", reason: "asked" };
  const faq = matchFaq(text, faqs);
  return faq ? { kind: "answer", faq } : { kind: "handover", reason: "no-match" };
}

/** Adds the visitor's message to their chat and the assistant's reply, unless the chat is already with the team. */
export function sendVisitorMessage(data: AssistantData, rawText: string, now: Date): AssistantData {
  const text = cleanText(rawText, 400);
  if (!text) return data;
  const at = now.toISOString();
  const existing = data.chats.find((chat) => chat.id === visitorChatId);
  const chat: Chat = existing ?? { id: visitorChatId, customer: "Your chat", status: "assistant", messages: [], updatedAt: at };
  const messages: ChatMessage[] = [...chat.messages, { id: makeId("m"), from: "visitor", text, at }];
  let status = chat.status;
  if (status === "assistant") {
    const reply = replyTo(text, data.faqs);
    if (reply.kind === "answer") {
      messages.push({ id: makeId("m"), from: "assistant", text: reply.faq.answer, at });
    } else {
      const lead = reply.reason === "no-match" ? "I don't have an approved answer for that. " : "";
      messages.push({ id: makeId("m"), from: "assistant", text: `${lead}${data.settings.handoverMessage}`, at });
      status = "team";
    }
  }
  const updated: Chat = { ...chat, status, messages, updatedAt: at };
  return { ...data, chats: [updated, ...data.chats.filter((item) => item.id !== visitorChatId)] };
}

/** A reply typed by the team in the sample admin's inbox. */
export function sendTeamReply(data: AssistantData, chatId: string, rawText: string, now: Date): AssistantData {
  const text = cleanText(rawText, 400);
  if (!text) return data;
  const at = now.toISOString();
  return {
    ...data,
    chats: data.chats.map((chat) =>
      chat.id === chatId
        ? { ...chat, status: "team", updatedAt: at, messages: [...chat.messages, { id: makeId("m"), from: "team", text, at }] }
        : chat
    )
  };
}

/** Clears the visitor's own chat so they can start again. */
export function clearVisitorChat(data: AssistantData): AssistantData {
  return { ...data, chats: data.chats.filter((chat) => chat.id !== visitorChatId) };
}

function sampleChat(
  id: string,
  customer: string,
  now: Date,
  minutes: number,
  lines: [ChatMessage["from"], string][],
  status: Chat["status"]
): Chat {
  return {
    id,
    customer,
    status,
    updatedAt: minutesAgo(now, minutes),
    messages: lines.map(([from, text], index) => ({
      id: `${id}-${index}`,
      from,
      text,
      at: minutesAgo(now, minutes + lines.length - index)
    }))
  };
}

export function defaultAssistantData(now: Date): AssistantData {
  const faqs = defaultFaqs.map((faq, index) => ({ ...faq, id: `faq-${index + 1}` }));
  const answer = (index: number) => faqs[index]?.answer ?? "";
  return {
    version: 1,
    faqs,
    settings: { ...defaultSettings },
    chats: [
      sampleChat(
        "chat-4",
        "Customer 4",
        now,
        12,
        [
          ["visitor", "Water is dripping from the indoor unit of my AC"],
          ["assistant", `I don't have an approved answer for that. ${defaultSettings.handoverMessage}`]
        ],
        "team"
      ),
      sampleChat(
        "chat-3",
        "Customer 3",
        now,
        48,
        [
          ["visitor", "How do I book a visit?"],
          ["assistant", answer(2)],
          ["visitor", "Tomorrow around 10 would be good"],
          ["assistant", `I don't have an approved answer for that. ${defaultSettings.handoverMessage}`],
          ["team", "Thanks. Tomorrow at 10 am works. A technician will message before setting out."]
        ],
        "team"
      ),
      sampleChat(
        "chat-2",
        "Customer 2",
        now,
        95,
        [
          ["visitor", "Can I pay by UPI?"],
          ["assistant", answer(4)]
        ],
        "assistant"
      ),
      sampleChat(
        "chat-1",
        "Customer 1",
        now,
        180,
        [
          ["visitor", "Are you open on Sunday?"],
          ["assistant", answer(0)],
          ["visitor", "Can I talk to a person?"],
          ["assistant", defaultSettings.handoverMessage]
        ],
        "team"
      )
    ]
  };
}

function isFaq(value: unknown): value is Faq {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.question === "string" &&
    typeof value.answer === "string" &&
    Array.isArray(value.phrases) &&
    value.phrases.every((phrase) => typeof phrase === "string")
  );
}

function isChat(value: unknown): value is Chat {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.customer === "string" &&
    (value.status === "assistant" || value.status === "team") &&
    Array.isArray(value.messages) &&
    value.messages.every(
      (message) =>
        isRecord(message) &&
        typeof message.text === "string" &&
        (message.from === "visitor" || message.from === "assistant" || message.from === "team")
    )
  );
}

/** Checks data read back from the browser, so a damaged or old copy is replaced instead of breaking the page. */
export function isAssistantData(value: unknown): value is AssistantData {
  if (!isRecord(value) || value.version !== 1) return false;
  const settings = value.settings;
  return (
    Array.isArray(value.faqs) &&
    value.faqs.every(isFaq) &&
    Array.isArray(value.chats) &&
    value.chats.every(isChat) &&
    isRecord(settings) &&
    typeof settings.greeting === "string" &&
    typeof settings.teamHours === "string" &&
    typeof settings.handoverMessage === "string"
  );
}

/** Splits the comma-separated phrases typed in the answer editor. */
export function parsePhrases(text: string) {
  return [
    ...new Set(
      text
        .split(",")
        .map((phrase) => cleanText(phrase, 60).toLowerCase())
        .filter(Boolean)
    )
  ].slice(0, 20);
}
