import { DurableObject, type DurableObjectState, type DurableObjectStorage } from "cloudflare:workers";
import { Database, type Who } from "@/lib/db/database";
import type { Query, Row, Schema } from "@/lib/db/engine";

/** A Durable Object's SQLite, in the shape this app uses. */
export function cloudflareSql(storage: DurableObjectStorage) {
  return {
    all: (query: string, params: (string | number | null | Uint8Array)[] = []) =>
      storage.sql.exec(query, ...params).toArray(),
    script: (statements: string) => {
      storage.sql.exec(statements);
    },
    transaction: <T>(run: () => T) => storage.transactionSync(run)
  };
}

/**
 * A database on Cloudflare: one Durable Object, with its own SQLite. Only this app's Worker can reach it, through the
 * methods below. Cloudflare keeps 30 days of its history (see `goBack`). The same in SyncNine and its Console.
 */
export abstract class DatabaseObject<Env> extends DurableObject<Env> {
  private readonly database: Database;

  constructor(state: DurableObjectState, env: Env, schema: Schema) {
    super(state, env);
    this.database = new Database(cloudflareSql(state.storage), schema, (tables) => this.tell(tables));
  }

  create() {
    this.database.create();
  }
  run(query: Query, who: Who) {
    return this.database.run(query, who);
  }
  call(name: string, args: Row, who: Who) {
    return this.database.call(name, args, who);
  }
  page(table?: string, after?: number) {
    return this.database.page(table, after);
  }
  startRestore() {
    this.database.startRestore();
  }
  putBack(table: string, rows: Row[]) {
    this.database.putBack(table, rows);
  }
  endRestore() {
    this.database.endRestore();
  }

  /** Puts everything back as it was at a moment in the last 30 days. Answers the bookmark that undoes this. */
  async goBack(to: string) {
    const at = Date.parse(to);
    const { storage } = this.ctx;
    const bookmark = Number.isNaN(at) ? to : await storage.getBookmarkForTime(at);
    const undo = await storage.onNextSessionRestoreBookmark(bookmark);
    // The restore happens as the database starts again, which it does on the next request.
    setTimeout(() => this.ctx.abort("Going back to an earlier moment."), 100);
    return undo;
  }

  /** Deletes everything, for a business that has left. */
  async destroy() {
    await this.ctx.storage.deleteAll();
    setTimeout(() => this.ctx.abort("Deleted."), 100);
  }

  // Live updates ------------------------------------------------------------------------------------------------------

  /** Opens a screen's live link. The Worker has already checked who is asking. */
  fetch(_request: Request): Response {
    const { 0: theirs, 1: ours } = new WebSocketPair();
    // Handed to Cloudflare, so an open screen costs nothing while nothing happens.
    this.ctx.acceptWebSocket(ours);
    return new Response(null, { status: 101, webSocket: theirs } as ResponseInit);
  }

  /** Open screens only hear which tables changed, never what is in them. They load the page again to see. */
  private tell(tables: string[]) {
    const message = JSON.stringify(tables);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        // That screen has just gone.
      }
    }
  }
  webSocketMessage() {
    // Screens have nothing to say.
  }
  webSocketClose(socket: WebSocket, code: number) {
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {
      // Already closed.
    }
  }
}
