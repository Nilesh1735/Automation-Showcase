/** What a backup holds: each table with its key. tests/backup.test.ts fails when a new table is missing here. */
export const tables = {
  settings: "id",
  subscription: "id",
  connections: "kind",
  connection_secrets: "kind",
  contacts: "id",
  conversations: "id",
  messages: "id",
  templates: "id",
  flows: "id",
  flow_sessions: "id",
  campaigns: "id",
  campaign_recipients: "id",
  rules: "id",
  rule_log: "id",
  posts: "id",
  comments: "id",
  lead_links: "id",
  leads: "id",
  lead_events: "id",
  logs: "id"
};

/** Left out: sign-ins can't be copied with their passwords, and rate limit hits last an hour. */
export const leftOut = ["staff", "visitor_hits"];

/** A table that is empty in a new project, to refuse a restore over real data. */
export const emptyWhenNew = "contacts";

/** The storage buckets whose files are kept too. */
export const buckets = ["media"];
