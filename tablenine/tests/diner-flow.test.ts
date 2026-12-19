import { beforeEach, describe, expect, it, vi } from "vitest";
import { hmacSha256Hex } from "@/lib/crypto";

type Call = [string, ...unknown[]];
type Query = { table: string; calls: Call[] };

const queries: Query[] = [];
let rows: Record<string, unknown> = {};
const rpc = vi.fn();
const env = { mode: "demo" as "demo" | "whatsapp" };

/** A stand-in for supabase-js: records each chained call and answers from `rows` when awaited. */
function from(table: string) {
  const query: Query = { table, calls: [] };
  queries.push(query);
  const builder: Record<string, unknown> = new Proxy(
    {},
    {
      get(_, prop: string) {
        if (prop === "then") {
          const has = (name: string) => query.calls.some(([call]) => call === name);
          const result = has("insert")
            ? { data: { id: "11111111-1111-4111-8111-111111111111", number: 1 }, error: null }
            : has("head") || query.calls.some(([call, , options]) => call === "select" && options)
              ? { count: (rows[`${table}:count`] as number) ?? 1, error: null }
              : { data: rows[table] ?? null, error: null };
          return (resolve: (value: unknown) => void) => resolve(result);
        }
        return (...args: unknown[]) => {
          query.calls.push([prop, ...args]);
          return builder;
        };
      }
    }
  );
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => ({ from, rpc }) }));
vi.mock("@/lib/data", () => ({
  checkOrderToken: vi.fn(),
  getMenu: vi.fn(),
  getSettings: vi.fn(),
  getTableByCode: vi.fn()
}));
vi.mock("@/lib/ratelimit", () => ({ takeVisitorHit: vi.fn(), requestIp: vi.fn(async () => "203.0.113.9") }));
vi.mock("@/lib/turnstile", () => ({ turnstileRefusal: vi.fn(async () => null) }));
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  hasOtpSecret: () => true,
  isDemo: () => env.mode === "demo",
  otpMode: () => env.mode,
  otpSecret: () => "otp-secret",
  whatsappConfig: () => (env.mode === "whatsapp" ? { token: "t", phoneNumberId: "p" } : null),
  whatsappDailyCodeLimit: () => 300
}));
vi.mock("@/lib/whatsapp", () => ({ sendWhatsAppCode: vi.fn(async () => true) }));

const data = await import("@/lib/data");
const { takeVisitorHit } = await import("@/lib/ratelimit");
const { turnstileRefusal } = await import("@/lib/turnstile");
const { placeOrder, requestCode, verifyCode } = await import("@/lib/diner");

const table = {
  id: "t1",
  label: "4",
  code: "de3000000000000000000002",
  active: true,
  position: 1,
  pickup: false,
  room: false
};
const release = vi.fn(async () => {});
const order = (overrides: Partial<Parameters<typeof placeOrder>[0]> = {}) => ({
  tableCode: table.code,
  cart: [{ itemId: "22222222-2222-4222-8222-222222222222", quantity: 1 }],
  note: "",
  payment: "counter" as const,
  guest: null,
  ...overrides
});

beforeEach(() => {
  vi.clearAllMocks();
  queries.length = 0;
  rows = {};
  env.mode = "demo";
  vi.mocked(data.getTableByCode).mockResolvedValue(table);
  vi.mocked(takeVisitorHit).mockResolvedValue({ ok: true, release });
});

describe("placeOrder does the cheapest checks first", () => {
  it("refuses a junk table code or an empty cart without any lookup", async () => {
    expect(await placeOrder(order({ tableCode: "zz" }))).toMatchObject({ ok: false, error: /isn't active/ });
    expect(await placeOrder(order({ cart: [] }))).toMatchObject({ ok: false });
    expect(data.getTableByCode).not.toHaveBeenCalled();
    expect(turnstileRefusal).not.toHaveBeenCalled();
    expect(takeVisitorHit).not.toHaveBeenCalled();
    expect(queries).toHaveLength(0);
  });

  it("refuses a malformed number proof without any lookup", async () => {
    const guest = { name: "", phone: "9999900001", proof: "junk", optIn: false };
    expect(await placeOrder(order({ guest }))).toMatchObject({ ok: false, error: /check your number/ });
    expect(data.getTableByCode).not.toHaveBeenCalled();
  });

  it("checks Turnstile before the table", async () => {
    vi.mocked(turnstileRefusal).mockResolvedValueOnce("The security check didn't pass. Please try again.");
    expect(await placeOrder(order(), "bad")).toMatchObject({ ok: false, error: /security check/ });
    expect(turnstileRefusal).toHaveBeenCalledWith("bad", "diner", "203.0.113.9", true);
    expect(data.getTableByCode).not.toHaveBeenCalled();
  });

  it("checks the visitor's limits, with this QR code, before the menu and settings", async () => {
    vi.mocked(takeVisitorHit).mockResolvedValueOnce({ ok: false, scope: "place", retryAfterSeconds: 300 });
    expect(await placeOrder(order())).toMatchObject({ ok: false, error: /this QR code/ });
    expect(takeVisitorHit).toHaveBeenCalledWith("order", { place: { code: table.code, pickup: false } });
    expect(data.getSettings).not.toHaveBeenCalled();
    expect(data.getMenu).not.toHaveBeenCalled();
  });

  it("counts only live orders on the table, and gives the hit back when the table is full", async () => {
    vi.mocked(data.getSettings).mockResolvedValue({
      restaurant_name: "Demo",
      accepting_orders: true,
      pay_at_counter: true,
      tax_percent: 5
    } as never);
    vi.mocked(data.getMenu).mockResolvedValue({
      categories: [],
      items: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          category_id: "c",
          name: "Masala Chai",
          description: "",
          price_paise: 5000,
          veg: true,
          available: true,
          position: 1,
          image_url: null,
          choices: []
        }
      ]
    });
    rows = { "orders:count": 15 };
    expect(await placeOrder(order())).toMatchObject({ ok: false, error: /Lots of orders/ });
    const count = queries.find((query) => query.table === "orders");
    expect(count?.calls).toContainEqual(["neq", "status", "cancelled"]);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("gives the hit back when the restaurant isn't taking orders", async () => {
    vi.mocked(data.getSettings).mockResolvedValue({ restaurant_name: "Demo", accepting_orders: false } as never);
    vi.mocked(data.getMenu).mockResolvedValue({ categories: [], items: [] });
    expect(await placeOrder(order())).toMatchObject({ ok: false, error: /isn't taking orders/ });
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe("requestCode", () => {
  const siteCounts = () =>
    queries.filter(
      (query) =>
        query.table === "otp_challenges" &&
        query.calls.some(([call, , options]) => call === "select" && options) &&
        !query.calls.some(([call]) => call === "eq")
    );

  it("refuses a junk table code or number without any lookup", async () => {
    expect(await requestCode("zz", "9999900001")).toMatchObject({ ok: false, error: /isn't active/ });
    expect(await requestCode(table.code, "12")).toMatchObject({ ok: false, error: /10-digit/ });
    expect(data.getTableByCode).not.toHaveBeenCalled();
    expect(takeVisitorHit).not.toHaveBeenCalled();
  });

  it("refuses when Turnstile fails, before any lookup, and never lets a Turnstile outage through", async () => {
    vi.mocked(turnstileRefusal).mockResolvedValueOnce("The security check isn't answering.");
    expect(await requestCode(table.code, "9999900001", "t")).toMatchObject({ ok: false });
    expect(turnstileRefusal).toHaveBeenCalledWith("t", "diner", "203.0.113.9", false);
    expect(data.getTableByCode).not.toHaveBeenCalled();
  });

  it("in the demo, counts per number and QR code but never site-wide", async () => {
    const result = await requestCode(table.code, "9999900001");
    expect(result).toMatchObject({ ok: true, value: { demoCode: "123456" } });
    expect(takeVisitorHit).toHaveBeenCalledWith("code", { place: { code: table.code, pickup: false }, paid: false });
    expect(siteCounts()).toHaveLength(0);
  });

  it("with WhatsApp, uses the paid limits and counts the site's codes for the day", async () => {
    env.mode = "whatsapp";
    rows = { otp_challenges: [{ created_at: new Date().toISOString() }] };
    expect(await requestCode(table.code, "9999900001")).toMatchObject({ ok: true });
    expect(takeVisitorHit).toHaveBeenCalledWith("code", { place: { code: table.code, pickup: false }, paid: true });
    expect(siteCounts()).toHaveLength(1);
  });

  it("with WhatsApp, refuses a second code to one number within a minute and gives the hit back", async () => {
    env.mode = "whatsapp";
    const now = new Date().toISOString();
    rows = { otp_challenges: [{ created_at: now }, { created_at: now }] };
    expect(await requestCode(table.code, "9999900001")).toMatchObject({ ok: false, error: /just sent/ });
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe("verifyCode", () => {
  const phone = "+919999900001";

  beforeEach(async () => {
    rows = {
      otp_challenges: {
        id: "c1",
        code_hash: await hmacSha256Hex("otp-secret", `otp|${phone}|123456`),
        attempts: 0,
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        verified_at: null
      }
    };
    rpc.mockResolvedValue({ data: 1, error: null });
  });

  it("counts tries per number and network, and a right code gives the hit back", async () => {
    expect(await verifyCode("9999900001", "123456")).toMatchObject({ ok: true });
    expect(takeVisitorHit).toHaveBeenCalledWith("verify", { number: phone });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("keeps the hit for a wrong code", async () => {
    expect(await verifyCode("9999900001", "654321")).toMatchObject({ ok: false, error: /doesn't match/ });
    expect(release).not.toHaveBeenCalled();
  });

  it("refuses before any lookup when the limit is reached", async () => {
    vi.mocked(takeVisitorHit).mockResolvedValueOnce({ ok: false, scope: "number", retryAfterSeconds: 600 });
    expect(await verifyCode("9999900001", "123456")).toMatchObject({ ok: false, error: /wrong codes/ });
    expect(queries).toHaveLength(0);
  });
});
