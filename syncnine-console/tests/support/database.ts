import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

/**
 * Stand-ins for what Supabase provides before migrations run: its three roles, auth.users and auth.uid() (read from
 * the same setting PostgREST sets), the storage bucket table, the extensions schema and the realtime publication.
 */
const supabaseStandIns = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (
  id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create schema extensions;
create publication supabase_realtime;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

/**
 * A Postgres (PGlite, in WebAssembly) with every migration in supabase/migrations applied in order. To test a
 * migration on existing data, stop `before` it, add the data, then run the rest `from` it `into` the same database.
 */
export async function migratedDatabase(part: { before?: string; from?: string; into?: PGlite } = {}) {
  const db = part.into ?? (await PGlite.create({ extensions: { pgcrypto } }));
  if (!part.into) await db.exec(supabaseStandIns);
  const folder = join(process.cwd(), "supabase", "migrations");
  for (const file of readdirSync(folder)
    .filter((name) => name.endsWith(".sql"))
    .filter((name) => (!part.before || name < part.before) && (!part.from || name >= part.from))
    .sort()) {
    await db.exec(readFileSync(join(folder, file), "utf8"));
  }
  return db;
}
