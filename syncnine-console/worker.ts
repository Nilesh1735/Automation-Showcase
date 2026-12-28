// The Worker's entry: OpenNext's handler for the pages, plus the database itself, which Next.js can't hold.
// @ts-expect-error: made by `opennextjs-cloudflare build`, so it exists only after a build.

import type { DurableObjectState } from "cloudflare:workers";
import handler from "./.open-next/worker.js";
import { DatabaseObject } from "./src/lib/db/object";
import { schema } from "./src/lib/db/schema";

/** The Console's one database. It exists once the first sign-in link is made (src/app/api/studio). */
export class Console extends DatabaseObject<unknown> {
  constructor(state: DurableObjectState, env: unknown) {
    super(state, env, schema);
  }
}

export default handler;
