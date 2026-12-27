/** What a backup holds: each table with its key. tests/backup.test.ts fails when a new table is missing here. */
export const tables = {
  settings: "id",
  clients: "id",
  invoices: "id",
  events: "id"
};

/** Left out: sign-ins can't be copied with their passwords, and rate limit hits last an hour. */
export const leftOut = ["staff", "visitor_hits"];

/** A table that is empty in a new project, to refuse a restore over real data. */
export const emptyWhenNew = "clients";

/** The storage buckets whose files are kept too. */
export const buckets = [];
