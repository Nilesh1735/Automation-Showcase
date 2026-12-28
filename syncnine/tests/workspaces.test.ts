import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** The real server code on databases and files in a temporary folder, as in `next dev`. Only the browser is stood in. */
const jar = vi.hoisted(() => new Map<string, string>());
/** Each try comes from its own network, so the limit on tries (tests/directory.test.ts) stays out of the way. */
const network = vi.hoisted(() => ({ last: 0 }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => (value ? jar.set(name, value) : jar.delete(name))
  }),
  headers: async () => new Headers({ "cf-connecting-ip": `192.0.2.${++network.last % 250}` })
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const key = "k".repeat(64);
const folders = [mkdtempSync(join(tmpdir(), "syncnine-")), mkdtempSync(join(tmpdir(), "syncnine-"))] as const;
const databases = Symbol.for("agentnine.localDatabases");

process.env.LOCAL_DATA = folders[0];
process.env.STUDIO_KEY = key;
process.env.SITE_URL = "https://syncnine.test";
process.env.SYNCNINE_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");

import { choosePasswordAction, signInAction, signOutAction } from "@/app/actions/auth";
import { addStaffAction, passwordLinkAction, removeStaffAction } from "@/app/actions/team";
import { GET as readFile, PUT as saveFile } from "@/app/api/files/[...path]/route";
import { POST } from "@/app/api/studio/route";
import { directoryClient, serviceClient, staffClient } from "@/lib/db/server";
import { resetLocalHits } from "@/lib/limiter";
import { requireStaff } from "@/lib/staff";
import { readMedia, signedMediaUrl, storeMedia, uploadTicket } from "@/lib/storage";
import { checkLicence, sendingPaused } from "@/lib/subscription";
import { currentWorkspace, inWorkspace } from "@/lib/workspace";
import { listFiles, putDatabaseBack, readDatabase, studio } from "../scripts/backup.mjs";

const call = studio("https://syncnine.test", key, (address: string | URL | Request, init?: RequestInit) =>
  POST(new Request(address, init))
);
const make = (email: string, licence = "") =>
  call({ do: "make", business: `Business of ${email}`, name: "Customer 1", email, licence });
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const none = { error: "" };
/** Where a server action sends the browser, or what it answers. */
const result = async (run: Promise<unknown>) => {
  try {
    return await run;
  } catch (error) {
    const digest = String((error as { digest?: string }).digest);
    return digest.startsWith("NEXT_REDIRECT") ? digest.split(";")[2] : Promise.reject(error);
  }
};
const signIn = (email: string, password: string) => {
  resetLocalHits();
  return result(signInAction(none, form({ email, password })));
};
const choose = (link: string, password: string) => {
  resetLocalHits();
  return result(
    choosePasswordAction(none, form({ key: new URL(link).searchParams.get("key") ?? "", password, repeat: password }))
  );
};

const first = { workspace: "", link: "" };
const second = { workspace: "", link: "" };
beforeAll(async () => {
  Object.assign(first, await make("one@example.com"));
  Object.assign(second, await make("two@example.com", `snl_${"a".repeat(43)}`));
});
afterAll(() => {
  const open = (globalThis as Record<symbol, unknown>)[databases];
  if (open) (open as Map<string, unknown>).clear();
  for (const folder of folders) {
    try {
      rmSync(folder, { recursive: true });
    } catch {
      // Windows keeps an open database's file until the process ends. It's in the temporary folder.
    }
  }
});

describe("making a business", () => {
  it("needs the Studio's key", async () => {
    const request = (headers: HeadersInit) =>
      new Request("https://syncnine.test/api/studio", { method: "POST", headers, body: '{"do":"list"}' });
    expect((await POST(request({}))).status).toBe(403);
    expect((await POST(request({ authorization: `Bearer ${"x".repeat(64)}` }))).status).toBe(403);
    process.env.STUDIO_KEY = "";
    expect((await POST(request({ authorization: "Bearer " }))).status).toBe(403);
    process.env.STUDIO_KEY = key;
    expect((await call({ do: "list" })).databases).toEqual([first.workspace, second.workspace]);
  });

  it("refuses an email that already signs in, and leaves nothing behind", async () => {
    await expect(make("One@example.com")).rejects.toThrow("already signs in");
    await expect(make("not an email")).rejects.toThrow();
    expect((await call({ do: "list" })).databases).toHaveLength(2);
  });

  it("answers the one it made when the Console asks again for the same client", async () => {
    const ask = {
      do: "make",
      client: "0b5c0a8e-4f7a-4a4e-9a51-2f3b1c9d8e7f",
      business: "Customer 3",
      name: "Customer 3"
    };
    const made = await call({ ...ask, email: "three@example.com", licence: `snl_${"b".repeat(43)}` });
    const again = await call({ ...ask, email: "three@example.com", licence: `snl_${"c".repeat(43)}` });
    expect(again.workspace).toBe(made.workspace);
    expect(again.link).not.toBe(made.link);
    const tables = await readDatabase(call, made.workspace);
    expect(tables.subscription[0].licence).toBe(`snl_${"c".repeat(43)}`);
    expect(tables.staff).toHaveLength(1);

    // One that stopped before it had an owner is made again.
    await directoryClient().rpc("remove_workspace", { workspace: made.workspace });
    const { data: half } = await directoryClient().rpc("add_workspace", {
      email: "three@example.com",
      client: ask.client
    });
    const whole = await call({ ...ask, email: "three@example.com", licence: "" });
    expect(whole.workspace).not.toBe(half);
    expect((await call({ do: "list" })).databases).toEqual([first.workspace, second.workspace, whole.workspace]);
    await directoryClient().rpc("remove_workspace", { workspace: whole.workspace });
  });

  it("starts it empty but for its name, its owner and its licence", async () => {
    const tables = (await readDatabase(call, second.workspace)) as Record<string, { [name: string]: unknown }[]>;
    const filled = Object.entries(tables).filter(([, rows]) => rows.length > 0);
    expect(filled.map(([name]) => name).sort()).toEqual([
      "accounts",
      "connections",
      "settings",
      "staff",
      "subscription"
    ]);
    expect(tables.settings?.[0]?.business_name).toBe("Business of two@example.com");
    expect(tables.subscription?.[0]?.licence).toBe(`snl_${"a".repeat(43)}`);
    expect(tables.accounts?.[0]).toMatchObject({ email: "two@example.com", password: "" });
  });
});

describe("checking in with the Console", () => {
  it("happens hourly, or at once when the Console says something changed", async () => {
    vi.stubEnv("CONSOLE_URL", "https://console.test");
    const status = { now: "active" };
    const fetcher = vi.fn(async (_address: string, _init: RequestInit) =>
      Response.json({ status: status.now, covered_until: "2030-01-31", pauses_after: "2030-02-07", pay_url: null })
    );
    vi.stubGlobal("fetch", fetcher);
    const paused = () => inWorkspace(second.workspace, () => sendingPaused());
    expect(await inWorkspace(second.workspace, () => checkLicence())).toBe("active");
    expect(await paused()).toBe(false);
    status.now = "paused";
    expect(await inWorkspace(second.workspace, () => checkLicence())).toBe("waiting");
    expect(await call({ do: "check in", workspace: second.workspace })).toEqual({ status: "paused" });
    expect(await paused()).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://console.test/api/licence");
    expect(fetcher.mock.calls[0]?.[1].headers).toMatchObject({ Authorization: `Bearer snl_${"a".repeat(43)}` });
    // The Studio's own has no licence, so it never checks in and never pauses.
    expect(await call({ do: "check in", workspace: first.workspace })).toEqual({ status: "off" });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

describe("signing in", () => {
  it("starts from a link that works once, then with the email and password", async () => {
    expect(await signIn("one@example.com", "a long password")).toMatchObject({
      error: expect.stringContaining("match")
    });
    expect(await choose(first.link, "short")).toMatchObject({ error: "Use at least 10 characters." });
    expect(await choose(first.link, "a long password")).toBe("/whatsapp/chat");
    expect(await requireStaff()).toMatchObject({ email: "one@example.com", role: "owner", name: "Customer 1" });
    expect(await currentWorkspace()).toBe(first.workspace);
    expect(await choose(first.link, "another password")).toMatchObject({ error: expect.stringContaining("ended") });

    expect(await result(signOutAction())).toBe("/login");
    expect(await result(requireStaff())).toBe("/login");
    expect(await signIn("one@example.com", "a wrong password")).toMatchObject({ error: expect.any(String) });
    expect(await signIn("ONE@example.com", "a long password")).toBe("/whatsapp/chat");
  });

  it("ends a session the moment its owner signs out, also for a copied cookie", async () => {
    const copy = new Map(jar);
    await result(signOutAction());
    for (const [name, value] of copy) jar.set(name, value);
    expect(await result(requireStaff())).toBe("/login");
    const asPerson = await staffClient();
    expect((await asPerson.from("contacts").select("name")).error?.code).toBe("42501");
    await signIn("one@example.com", "a long password");
  });
});

describe("a team", () => {
  it("adds people, gives them a new link, and shuts them out when they leave", async () => {
    const add = (email: string) =>
      addStaffAction(none, form({ email, name: "Agent 1", role: "agent", password: "first password" }));
    expect(await add("two@example.com")).toMatchObject({ error: "That email already has an account." });
    expect(await add("agent@example.com")).toMatchObject({ error: "" });
    expect(await add("agent@example.com")).toMatchObject({ error: "That email already has an account." });
    const { data: agent } = await serviceClient().from("staff").select("user_id").eq("name", "Agent 1").single();
    const member = form({ member: agent?.user_id });
    const owner = new Map(jar);

    expect(await signIn("agent@example.com", "first password")).toBe("/whatsapp/chat");
    expect(await removeStaffAction(none, member)).toMatchObject({ error: "Only the owner can change the team." });
    const agentCookie = new Map(jar);

    for (const [name, value] of owner) jar.set(name, value);
    const { link = "" } = await passwordLinkAction(none, member);
    expect(link).toMatch(/^https:\/\/syncnine\.test\/password\?key=/);
    expect(await removeStaffAction(none, member)).toMatchObject({ error: "" });
    expect(await choose(link, "after leaving")).toMatchObject({ error: expect.stringContaining("ended") });
    for (const [name, value] of agentCookie) jar.set(name, value);
    expect(await result(requireStaff())).toBe("/login");
    expect(await signIn("agent@example.com", "first password")).toMatchObject({ error: expect.any(String) });
    for (const [name, value] of owner) jar.set(name, value);
    // The email is free for another business now.
    await make("agent@example.com");
  });
});

describe("keeping businesses apart", () => {
  it("shows each only its own rows, whoever asks", async () => {
    await serviceClient().from("contacts").insert({ channel: "whatsapp", external_id: "919800000001", name: "Of one" });
    const names = async () => (await serviceClient().from("contacts").select("name")).data?.map((row) => row.name);
    expect(await names()).toEqual(["Of one"]);
    expect(await inWorkspace(second.workspace, names)).toEqual([]);
    expect(await choose(second.link, "a second password")).toBe("/whatsapp/chat");
    expect(await names()).toEqual([]);
    expect((await (await staffClient()).from("contacts").select("name")).data).toEqual([]);
  });

  it("answers nothing for a business that doesn't exist, and doesn't start one", async () => {
    const nobody = await inWorkspace("bcdfghjkmn", async () => serviceClient().from("contacts").select("name"));
    expect(nobody.error?.code).toBe("no-database");
    expect((await call({ do: "list" })).databases).not.toContain("bcdfghjkmn");
  });
});

describe("files", () => {
  const get = (address: string, headers: HeadersInit = {}) => readFile(new Request(address, { headers }));
  const put = (address: string, body: string, length = body.length) =>
    saveFile(
      new Request(`https://syncnine.test${address}`, {
        method: "PUT",
        body,
        headers: { "content-length": String(length) }
      })
    );

  it("uploads once, exactly what was announced, and shows it by a signed link", async () => {
    const { path, address } = await uploadTicket("image/png", 10);
    expect((await put(address, "0123")).status).toBe(400);
    expect((await put(address.replace("size=10", "size=11"), "0123456789a")).status).toBe(403);
    expect((await put(address, "0123456789")).status).toBe(201);
    expect((await put(address, "9876543210")).status).toBe(409);
    const link = await signedMediaUrl(path, 300);
    const whole = await get(link);
    expect(whole.headers.get("content-type")).toBe("image/png");
    expect(await whole.text()).toBe("0123456789");
    const part = await get(link, { range: "bytes=2-4" });
    expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([206, "bytes 2-4/10", "234"]);
    expect(await (await get(link, { range: "bytes=-3" })).text()).toBe("789");
    expect((await get(link, { range: "bytes=50-" })).status).toBe(416);
    expect((await get(link.replace("key=", "key=0"))).status).toBe(404);
    expect((await get(link.replace(/until=\d+/, "until=9999999999"))).status).toBe(404);
    // Another business can't open it, or guess its way there.
    const other = await inWorkspace(first.workspace, () => signedMediaUrl(path, 300));
    expect((await get(other)).status).toBe(404);
    expect((await get("https://syncnine.test/api/files/../secret.png?until=9999999999&key=x")).status).toBe(404);
  });

  it("never lets a file from outside run on SyncNine's own address", async () => {
    const page = new Blob(["<script>alert(1)</script>"], { type: "text/html" });
    const answer = await get(await signedMediaUrl(await storeMedia("whatsapp/in", page, "text/html"), 300));
    expect(answer.headers.get("content-type")).toBe("application/octet-stream");
    expect(answer.headers.get("content-disposition")).toBe("attachment");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("holds a file in memory only while it's small enough", async () => {
    const path = await storeMedia("uploads/2026-12", new Blob(["12345"]), "application/pdf");
    expect(await ((await readMedia(path)) as Blob).text()).toBe("12345");
    expect(await readMedia(path, 4)).toBe("too-large");
    expect(await readMedia("uploads/2026-12/missing.pdf")).toBeNull();
  });
});

describe("a backup", () => {
  it("holds everything but sessions, and goes back into an empty app only", async () => {
    await inWorkspace(first.workspace, async () => {
      const db = serviceClient();
      const tricky = `It's "quoted"; -- नमस्ते\n😀 {"a": 1}`;
      await db.from("contacts").update({ name: tricky }).eq("external_id", "919800000001");
      await db.rpc("capture_lead", {
        p_lead: { source: "manual", phone: "919800000001", answers: { "When?": "Friday" } }
      });
      // More than one page.
      await db.from("logs").insert(Array.from({ length: 1203 }, (_, n) => ({ area: "system", body: `Line ${n}` })));
      await db.from("logs").delete().eq("body", "Line 7");
    });
    const before = (await readDatabase(call, first.workspace)) as Record<string, { [name: string]: unknown }[]>;
    expect(before.logs?.filter((row) => String(row.body).startsWith("Line"))).toHaveLength(1202);
    expect(Object.keys(before)).not.toContain("sessions");
    expect(await listFiles(call, second.workspace)).toHaveLength(3);
    await expect(putDatabaseBack(call, first.workspace, before)).rejects.toThrow("already a database");

    // As if everything was lost: a new, empty app.
    process.env.LOCAL_DATA = folders[1];
    ((globalThis as Record<symbol, unknown>)[databases] as Map<string, unknown>).clear();
    expect((await call({ do: "list" })).databases).toEqual([]);
    await expect(call({ do: "put back", database: first.workspace, table: "logs", rows: [] })).rejects.toThrow("Start");
    await putDatabaseBack(call, first.workspace, before);
    expect(await readDatabase(call, first.workspace)).toEqual(before);
    expect((await call({ do: "list" })).databases).toEqual([first.workspace]);
    expect(await signIn("one@example.com", "a long password")).toBe("/whatsapp/chat");
    // New rows carry on after the restored ones.
    await serviceClient().from("logs").insert({ area: "system", body: "After" });
    const last = await serviceClient().from("logs").select("body").order("id", { ascending: false }).limit(1).single();
    expect(last.data?.body).toBe("After");
  });
});
