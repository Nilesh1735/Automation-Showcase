import { DbError, type DbFunction, type Schema } from "@/lib/db/engine";
import { hitColumns, hitTables, visitorRelease, visitorTake } from "@/lib/db/limits";
import { passwordMatches, unknownPassword } from "@/lib/db/password";
import { now } from "@/lib/db/shared";

/**
 * SyncNine's directory: which businesses there are, and which one each email signs in to. One for all of them. What
 * belongs to a business (its people, passwords, chats, leads) is in that business's own database.
 */
const tables = `
create table workspaces (
  id text primary key,
  -- The Console's id for the client it belongs to, if the Console made it.
  client text unique,
  created_at text not null default ${now}
) strict;

create table logins (
  email text primary key check (length(email) between 3 and 254 and email = lower(email)),
  workspace text not null references workspaces (id) on delete cascade,
  created_at text not null default ${now}
) strict;
create index logins_workspace_idx on logins (workspace);

create table scheduler (
  id integer primary key default 1 check (id = 1),
  last_run_at text
) strict;
insert into scheduler default values;
`;

/** No vowels, and no letters or digits that look alike. */
const letters = "bcdfghjkmnpqrstvwxz23456789";
/** 10 characters, so an address with a guessed one leads nowhere. */
export const workspacePattern = /^[bcdfghjkmnpqrstvwxz2-9]{10}$/;

function newId() {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => letters[byte % letters.length]).join("");
}

/** Registers a business with its owner's email, or answers null when that email already signs in somewhere. */
const addWorkspace: DbFunction = {
  access: "server",
  run: ({ email, client = null }, { engine }) => {
    const owner = String(email).toLowerCase();
    if (engine.find("logins", "email = ?", [owner]).length > 0) return null;
    const id = newId();
    engine.insert("workspaces", { id, client });
    engine.insert("logins", { email: owner, workspace: id });
    return id;
  }
};

/** The workspace the Console already made for a client, or null. */
const workspaceOfClient: DbFunction = {
  access: "server",
  run: ({ client }, { engine }) => engine.find("workspaces", "client = ?", [String(client)])[0]?.id ?? null
};

/** Lists a business again after its database was put back from a backup. Fails when an email is in use elsewhere. */
const relistWorkspace: DbFunction = {
  access: "server",
  run: ({ workspace, emails }, { engine }) => {
    const id = String(workspace);
    if (!workspacePattern.test(id)) throw new DbError("22P02", "That isn't a workspace's id.");
    if (engine.find("workspaces", "id = ?", [id]).length === 0) engine.insert("workspaces", { id });
    for (const email of emails as string[]) {
      const known = engine.find("logins", "email = ?", [email])[0];
      if (known && known.workspace !== id) throw new DbError("23505", `${email} signs in to another business.`);
      if (!known) engine.insert("logins", { email, workspace: id });
    }
    return null;
  }
};

const removeWorkspace: DbFunction = {
  access: "server",
  run: ({ workspace }, { engine }) => engine.remove("workspaces", "id = ?", [String(workspace)]).length > 0
};

const listWorkspaces: DbFunction = {
  access: "server",
  run: (_, { engine }) => engine.sql.all("select id from workspaces order by created_at, id").map((row) => row.id)
};

/** Whether the email is this business's now. False when it signs in to another one. */
const claimLogin: DbFunction = {
  access: "server",
  run: ({ email, workspace }, { engine }) => {
    const address = String(email).toLowerCase();
    const known = engine.find("logins", "email = ?", [address])[0];
    if (known) return known.workspace === workspace;
    engine.insert("logins", { email: address, workspace });
    return true;
  }
};

const releaseLogin: DbFunction = {
  access: "server",
  run: ({ email, workspace }, { engine }) =>
    engine.remove("logins", "email = ? and workspace = ?", [String(email).toLowerCase(), String(workspace)]).length > 0
};

/** The business an email signs in to. */
const findLogin: DbFunction = {
  access: "server",
  run: ({ email }, { engine }) => {
    const known = engine.find("logins", "email = ?", [String(email).toLowerCase()])[0];
    if (known) return known.workspace;
    // As long as checking a password takes, so the time doesn't tell which emails have a sign-in.
    passwordMatches("nobody", unknownPassword);
    return null;
  }
};

/** Notes that the scheduler has run, for the health check. */
const noteRun: DbFunction = {
  access: "server",
  run: (_, { engine, now: at }) => {
    engine.update("scheduler", { last_run_at: at }, "id = 1");
    return null;
  }
};

const lastRun: DbFunction = {
  access: "server",
  run: (_, { engine }) => {
    const row = engine.find("scheduler")[0];
    if (!row) throw new DbError("XX000", "The scheduler's row is missing.");
    return row.last_run_at;
  }
};

export const directorySchema: Schema = {
  migrations: [hitTables + tables],
  tables: {
    ...hitColumns,
    workspaces: { key: "id", columns: { id: "text", client: "id?", created_at: "time" } },
    logins: { key: "email", columns: { email: "text", workspace: "text", created_at: "time" } },
    scheduler: { key: "id", columns: { id: "number", last_run_at: "time?" } }
  },
  relations: [{ from: "logins", column: "workspace", to: "workspaces" }],
  // Nothing for staff: only the server asks the directory.
  access: {},
  hooks: {},
  functions: {
    visitor_take: visitorTake(["sign_in"]),
    visitor_release: visitorRelease,
    add_workspace: addWorkspace,
    workspace_of_client: workspaceOfClient,
    relist_workspace: relistWorkspace,
    remove_workspace: removeWorkspace,
    list_workspaces: listWorkspaces,
    claim_login: claimLogin,
    release_login: releaseLogin,
    find_login: findLogin,
    note_run: noteRun,
    last_run: lastRun
  },
  live: []
};
