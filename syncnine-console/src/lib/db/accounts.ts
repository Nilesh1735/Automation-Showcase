import type { Context, DbFunction, Row, Table } from "@/lib/db/engine";
import { hashPassword, passwordMatches, unknownPassword } from "@/lib/db/password";
import { now as nowSql } from "@/lib/db/shared";

/**
 * Signing in. The app sends the SHA-256 of a session's or link's random token, so the token itself is only ever in
 * the person's cookie or link. The same file in SyncNine and its Console.
 */
export const accountTables = `
create table accounts (
  user_id text primary key,
  email text not null unique check (length(email) between 3 and 254 and email = lower(email)),
  -- From password.ts. Never the password itself. Empty until the person has chosen one.
  password text not null check (length(password) <= 300),
  created_at text not null default ${nowSql}
) strict;

create table sessions (
  -- SHA-256 of what the cookie holds, so a copy of the database can't sign anyone in.
  id text primary key check (length(id) = 64),
  user_id text not null references accounts (user_id) on delete cascade,
  created_at text not null default ${nowSql},
  expires_at text not null
) strict;
create index sessions_user_idx on sessions (user_id);

-- One-time links for choosing a password: for a new business's owner, and for someone who forgot theirs.
create table links (
  id text primary key check (length(id) = 64),
  user_id text not null references accounts (user_id) on delete cascade,
  expires_at text not null
) strict;
create index links_user_idx on links (user_id);
`;

export const accountColumns: Record<string, Table> = {
  accounts: {
    key: "user_id",
    newIds: ["user_id"],
    columns: { user_id: "id", email: "text", password: "text", created_at: "time" }
  },
  sessions: {
    key: "id",
    passing: true,
    columns: { id: "text", user_id: "id", created_at: "time", expires_at: "time" }
  },
  links: { key: "id", passing: true, columns: { id: "text", user_id: "id", expires_at: "time" } }
};

export const accountRelations = [
  { from: "sessions", column: "user_id", to: "accounts" },
  { from: "links", column: "user_id", to: "accounts" }
];

const day = 24 * 60 * 60_000;
/** A session ends after 30 days without a visit. */
const sessionDays = 30;
/** A link for choosing a password works once, for two days. */
const linkDays = 2;
const later = (at: Date, days: number) => new Date(at.getTime() + days * day);

function startSession({ engine, now }: Context, session: string, userId: string) {
  engine.remove("sessions", "expires_at <= ?", [now.toISOString()]);
  engine.insert("sessions", { id: session, user_id: userId, created_at: now, expires_at: later(now, sessionDays) });
}

const signIn: DbFunction = {
  access: "server",
  run: ({ email, password, session }, context) => {
    const account = context.engine.find("accounts", "email = ?", [String(email).toLowerCase()])[0];
    // Someone unknown takes as long as a wrong password, so the time doesn't tell who has a sign-in.
    const matches = passwordMatches(String(password), account?.password || unknownPassword);
    if (!account || !matches) return null;
    startSession(context, session, account.user_id);
    return { user_id: account.user_id };
  }
};

/** Who a session belongs to, or null. Asked on every page, so someone removed from the team is out at once. */
const whoIs: DbFunction = {
  access: "server",
  run: ({ session }, { engine, now }) => {
    const row = engine.sql.all(
      `select s.expires_at, a.user_id, a.email, p.name, p.role from sessions s
       join accounts a on a.user_id = s.user_id join staff p on p.user_id = s.user_id
       where s.id = ? and s.expires_at > ?`,
      [String(session), now.toISOString()]
    )[0];
    if (!row) return null;
    const { expires_at: ends, ...person } = row;
    // Moved on at most once a day, so an ordinary page view writes nothing.
    if (ends < later(now, sessionDays - 1).toISOString())
      engine.update("sessions", { expires_at: later(now, sessionDays) }, "id = ?", [session]);
    return person;
  }
};

const signOut: DbFunction = {
  access: "server",
  run: ({ session }, { engine }) => engine.remove("sessions", "id = ?", [String(session)]).length > 0
};

/** Needs the current password, and signs the person out everywhere else. */
const changePassword: DbFunction = {
  access: "server",
  run: ({ user_id: id, current, password, session }, { engine }) => {
    const account = engine.find("accounts", "user_id = ?", [id])[0];
    if (!account || !passwordMatches(String(current), account.password)) return false;
    engine.update("accounts", { password: hashPassword(password) }, "user_id = ?", [id]);
    engine.remove("sessions", "user_id = ? and id <> ?", [id, String(session)]);
    return true;
  }
};

/** Adds someone to the team, with a first password or none yet (they choose it from a link). */
const addAccount: DbFunction = {
  access: "server",
  run: ({ email, name, role, password }, { engine, actor, now }) => {
    const hashed = password ? hashPassword(password) : "";
    const { user_id: id } = engine.insert(
      "accounts",
      { email: String(email).toLowerCase(), password: hashed, created_at: now },
      actor
    ) as Row;
    engine.insert("staff", { user_id: id, name, role, created_at: now }, actor);
    return { user_id: id };
  }
};

/** Ends someone's sign-in and their place on the team. Their work stays, without their name. Answers their email. */
const removeAccount: DbFunction = {
  access: "server",
  run: ({ user_id: id }, { engine, actor }) => {
    engine.remove("staff", "user_id = ?", [id], actor);
    return engine.remove("accounts", "user_id = ?", [id], actor)[0]?.email ?? null;
  }
};

/** Replaces the person's earlier link, if any. */
const makeLink: DbFunction = {
  access: "server",
  run: ({ user_id: id, link }, { engine, now }) => {
    engine.remove("links", "user_id = ? or expires_at <= ?", [id, now.toISOString()]);
    engine.insert("links", { id: link, user_id: id, expires_at: later(now, linkDays) });
    return null;
  }
};

/** Whose link it is, while it works. */
const readLink: DbFunction = {
  access: "server",
  run: ({ link }, { engine, now }) =>
    engine.sql.all(
      `select a.email, p.name from links l join accounts a on a.user_id = l.user_id
       join staff p on p.user_id = l.user_id where l.id = ? and l.expires_at > ?`,
      [String(link), now.toISOString()]
    )[0] ?? null
};

/** Sets the password from a link, ends every earlier session and signs the person in. */
const spendLink: DbFunction = {
  access: "server",
  run: ({ link, password, session }, context) => {
    const { engine, now } = context;
    const found = engine.find("links", "id = ? and expires_at > ?", [String(link), now.toISOString()])[0];
    if (!found) return null;
    const { user_id: id } = found;
    engine.remove("links", "user_id = ?", [id]);
    engine.remove("sessions", "user_id = ?", [id]);
    engine.update("accounts", { password: hashPassword(password) }, "user_id = ?", [id]);
    startSession(context, session, id);
    return { user_id: id };
  }
};

export const accountFunctions: Record<string, DbFunction> = {
  sign_in: signIn,
  who_is: whoIs,
  sign_out: signOut,
  change_password: changePassword,
  add_account: addAccount,
  remove_account: removeAccount,
  make_link: makeLink,
  read_link: readLink,
  spend_link: spendLink
};
