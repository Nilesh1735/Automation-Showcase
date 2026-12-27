import "server-only";
import { graphHosts, graphVersion } from "@/lib/env";
import { pausedMessage, sendingPaused } from "@/lib/subscription";

export type GraphHost = "facebook" | "instagram";

export type GraphError = {
  message: string;
  code: number;
  subcode: number;
  status: number;
  /** Meta didn't answer in time, so it may or may not have done what was asked. */
  timedOut?: boolean;
};
export type GraphResult<T> = { ok: true; data: T } | { ok: false; error: GraphError };

type Options = {
  method?: "GET" | "POST" | "DELETE";
  token?: string;
  /** "Bearer" (default) or "OAuth" (Meta's upload sessions use the OAuth scheme). */
  scheme?: "Bearer" | "OAuth";
  host?: GraphHost;
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  form?: FormData;
  body?: BodyInit;
  headers?: Record<string, string>;
  /** Skip the version prefix (OAuth token endpoints on graph.instagram.com have none). */
  unversioned?: boolean;
  timeoutMs?: number;
  /** A message, comment reply or post: refused without calling Meta while the subscription is paused. */
  sends?: boolean;
};

/** The address for a Graph path on the chosen host, with the API version in front unless `unversioned`. */
export function graphUrl(path: string, host: GraphHost = "facebook", unversioned = false) {
  const base = graphHosts()[host];
  const clean = path.replace(/^\/+/, "");
  return `${base}/${unversioned ? "" : `${graphVersion()}/`}${clean}`;
}

/** Meta's error, read from its usual { error: { message, code, error_subcode } } shape. */
export function readGraphError(status: number, body: unknown): GraphError {
  const error = (body as { error?: { message?: unknown; code?: unknown; error_subcode?: unknown } } | null)?.error;
  return {
    status,
    message: typeof error?.message === "string" ? error.message.slice(0, 400) : `Meta answered with status ${status}.`,
    code: typeof error?.code === "number" ? error.code : 0,
    subcode: typeof error?.error_subcode === "number" ? error.error_subcode : 0
  };
}

/**
 * One call to Meta's Graph API. Never throws: network failures and timeouts come back as errors with status 0.
 * Never logs the token, the body or the answer.
 */
export async function graph<T = Record<string, unknown>>(path: string, options: Options = {}): Promise<GraphResult<T>> {
  if (options.sends && (await sendingPaused())) {
    return { ok: false, error: { status: 0, code: 0, subcode: 0, message: pausedMessage } };
  }
  const url = new URL(graphUrl(path, options.host, options.unversioned));
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers.Authorization = `${options.scheme ?? "Bearer"} ${options.token}`;
  let body: BodyInit | undefined = options.body;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? (body ? "POST" : "GET"),
      headers,
      body,
      cache: "no-store",
      // Cloudflare Workers refuse the "error" redirect mode (every call would fail), so redirects are caught below.
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000)
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      ok: false,
      error: {
        status: 0,
        code: 0,
        subcode: 0,
        message: timedOut ? "Meta didn't answer in time." : "Couldn't reach Meta.",
        ...(timedOut ? { timedOut } : {})
      }
    };
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {});
    return {
      ok: false,
      error: { status: response.status, code: 0, subcode: 0, message: "Meta answered with a redirect." }
    };
  }
  const text = await response.text().catch(() => "");
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = null;
  }
  if (!response.ok || parsed === null) return { ok: false, error: readGraphError(response.status, parsed) };
  return { ok: true, data: parsed as T };
}

/** Follows `paging.next` cursors for list endpoints, up to `maxPages` pages. */
export async function graphList<T>(
  path: string,
  options: Options & { maxPages?: number } = {}
): Promise<GraphResult<T[]>> {
  const items: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < (options.maxPages ?? 5); page += 1) {
    const result = await graph<{ data?: T[]; paging?: { cursors?: { after?: string }; next?: string } }>(path, {
      ...options,
      query: { ...options.query, ...(after ? { after } : {}) }
    });
    if (!result.ok) return result;
    items.push(...(result.data.data ?? []));
    after = result.data.paging?.next ? result.data.paging.cursors?.after : undefined;
    if (!after) break;
  }
  return { ok: true, data: items };
}

/**
 * Why a message failed when the next one would fail too: Meta is down, a sending limit, the account or the template.
 * null when it's about this one person or message. Codes from Meta's WhatsApp Cloud API error list.
 */
export type SendTrouble = "meta" | "limit" | "account" | "template";

export function sendTrouble(error: GraphError): SendTrouble | null {
  if (error.message === pausedMessage) return "account";
  if (error.status === 0) return "meta";
  if (error.status === 429 || [4, 80007, 130429, 131048].includes(error.code)) return "limit";
  if ([132001, 132007, 132015, 132016].includes(error.code)) return "template";
  if (
    error.status === 401 ||
    [3, 10, 190, 368, 131031, 131042, 131045].includes(error.code) ||
    (error.code >= 200 && error.code < 300)
  ) {
    return "account";
  }
  if (error.status >= 500 || [2, 131016, 133004].includes(error.code)) return "meta";
  return null;
}

/** A plain sentence for staff about a Graph error, with the fix where Meta's codes say what it is. */
export function explainGraphError(error: GraphError) {
  if (error.status === 0) return error.message;
  if (error.code === 190) {
    // Code 190 covers a password change, logging out of Facebook, removing the app and more; Meta's own words say which.
    const reason = error.message.trim().slice(0, 300);
    return `Meta says the access token has expired or was revoked${reason ? ` (${reason})` : ""}. Connect again in settings.`;
  }
  if (error.code === 10 || error.code === 200 || (error.code >= 200 && error.code < 300)) {
    return `Meta refused for lack of permission: ${error.message}`;
  }
  if (error.code === 131047) return "More than 24 hours since the customer's last message. Send an approved template.";
  if (error.code === 131026) return "This number can't receive the message (not on WhatsApp, or an old app version).";
  if (error.code === 4 || error.code === 80007 || error.code === 130429) {
    return "Meta's rate limit was hit. Wait a few minutes and try again.";
  }
  return `Meta: ${error.message}`;
}
