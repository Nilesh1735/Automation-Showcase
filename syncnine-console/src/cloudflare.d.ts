/** The few parts of Cloudflare's runtime this app uses. Its full types would replace the browser's. */
declare module "cloudflare:workers" {
  export interface DurableObjectStorage {
    sql: {
      exec(
        query: string,
        ...params: (string | number | null | Uint8Array)[]
      ): { toArray(): Record<string, string | number | null | ArrayBuffer>[] };
    };
    transactionSync<T>(run: () => T): T;
    getBookmarkForTime(at: number | Date): Promise<string>;
    onNextSessionRestoreBookmark(bookmark: string): Promise<string>;
    deleteAll(): Promise<void>;
  }
  export interface DurableObjectState {
    storage: DurableObjectStorage;
    acceptWebSocket(socket: WebSocket): void;
    getWebSockets(): WebSocket[];
    abort(reason?: string): void;
  }
  export abstract class DurableObject<Env = unknown> {
    protected readonly ctx: DurableObjectState;
    protected readonly env: Env;
    constructor(state: DurableObjectState, env: Env);
  }
}

declare const WebSocketPair: { new (): { 0: WebSocket; 1: WebSocket } };
