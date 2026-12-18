import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dayLabel,
  pausedText,
  readLicenceAnswer,
  renewalBanner,
  stopsSending,
  type Subscription
} from "@/lib/subscription-rules";

const site = "https://console.example.com";
const id = "0b5c0a8e-4f7a-4a4e-9a51-2f3b1c9d8e7f";
const key = "c".repeat(64);
const sub = (status: Subscription["status"], extra: Partial<Subscription> = {}): Subscription => ({
  status,
  covered_until: "2027-01-31",
  pauses_after: "2027-02-07",
  pay_url: "",
  ...extra
});

describe("the console's answer", () => {
  it("keeps the status, dates and the console's own pay link", () => {
    expect(
      readLicenceAnswer(
        {
          status: "due",
          covered_until: "2027-01-31",
          pauses_after: "2027-02-07",
          pay_url: `${site}/pay/${id}?k=${key}`
        },
        site
      )
    ).toEqual(sub("due", { pay_url: `${site}/pay/${id}?k=${key}` }));
  });

  it("drops pay links to anywhere else, and refuses odd answers", () => {
    expect(
      readLicenceAnswer({ status: "due", pay_url: `https://evil.example/pay/${id}?k=${key}` }, site)?.pay_url
    ).toBe("");
    expect(readLicenceAnswer({ status: "due", pay_url: `${site}/pay/${id}?k=${key}&x=1` }, site)?.pay_url).toBe("");
    expect(readLicenceAnswer({ status: "due", covered_until: "soon" }, site)?.covered_until).toBeNull();
    expect(readLicenceAnswer({ status: "free" }, site)).toBeNull();
    expect(readLicenceAnswer("active", site)).toBeNull();
    expect(readLicenceAnswer(null, site)).toBeNull();
  });
});

describe("what the team sees", () => {
  it("stops sending only when not paid, expired, paused or cancelled", () => {
    expect(["unpaid", "expired", "paused", "cancelled"].map((s) => stopsSending(s as Subscription["status"]))).toEqual([
      true,
      true,
      true,
      true
    ]);
    expect(["trial", "active", "due", "overdue"].map((s) => stopsSending(s as Subscription["status"]))).toEqual([
      false,
      false,
      false,
      false
    ]);
  });

  it("shows a renewal banner when due or overdue", () => {
    expect(renewalBanner(sub("due"))).toBe("Your SyncNine plan renews on 1 February.");
    expect(renewalBanner(sub("overdue"))).toBe("Your SyncNine payment is overdue. Sending pauses after 7 February.");
    expect(renewalBanner(sub("active"))).toBeNull();
    expect(renewalBanner(null)).toBeNull();
    expect(dayLabel("2027-12-31", true)).toBe("31 December 2027");
  });

  it("explains a pause", () => {
    expect(pausedText("paused").title).toBe("SyncNine is paused");
    expect(pausedText("cancelled").title).toContain("ended");
    expect(pausedText("unpaid").title).toContain("first payment");
  });
});

describe("sending while paused", () => {
  afterEach(() => {
    vi.doUnmock("@/lib/subscription");
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("refuses sends without calling Meta, and lets other calls through", async () => {
    vi.resetModules();
    vi.doMock("@/lib/subscription", () => ({
      sendingPaused: async () => true,
      pausedMessage: "Sending is paused until the SyncNine subscription is renewed."
    }));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendMessage } = await import("@/lib/meta/whatsapp");
    const { graph } = await import("@/lib/meta/graph");
    const sent = await sendMessage({ phoneNumberId: "1", token: "t", wabaId: "w" } as never, {});
    expect(sent).toEqual({
      ok: false,
      error: {
        status: 0,
        code: 0,
        subcode: 0,
        message: "Sending is paused until the SyncNine subscription is renewed."
      }
    });
    expect(fetchMock).not.toHaveBeenCalled();
    const read = await graph("me", { token: "t" });
    expect(read.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
