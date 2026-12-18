import { describe, expect, it } from "vitest";
import { bearerKey, isLicenceKey, licenceAnswer, newLicenceKey, sha256Hex } from "@/lib/licence";

const id = "0b5c0a8e-4f7a-4a4e-9a51-2f3b1c9d8e7f";
const key = "b".repeat(64);

describe("licence keys", () => {
  it("makes random keys in one format", () => {
    const first = newLicenceKey();
    expect(isLicenceKey(first)).toBe(true);
    expect(first).not.toBe(newLicenceKey());
    expect(isLicenceKey("snl_short")).toBe(false);
  });

  it("hashes with SHA-256", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("reads only well-formed bearer keys", () => {
    const good = newLicenceKey();
    expect(bearerKey(`Bearer ${good}`)).toBe(good);
    expect(bearerKey(`bearer  ${good}`)).toBe(good);
    expect(bearerKey(good)).toBe("");
    expect(bearerKey("Bearer snl_bad")).toBe("");
    expect(bearerKey(null)).toBe("");
  });
});

describe("licence answer", () => {
  it("passes the status and dates, and builds the waiting pay link", () => {
    expect(
      licenceAnswer(
        {
          status: "due",
          covered_until: "2027-01-31",
          pauses_after: "2027-02-07",
          invoice_id: id,
          invoice_key: key,
          invoice_status: "open"
        },
        "https://console.example.com"
      )
    ).toEqual({
      status: "due",
      covered_until: "2027-01-31",
      pauses_after: "2027-02-07",
      pay_url: `https://console.example.com/pay/${id}?k=${key}`
    });
  });

  it("gives no pay link without a waiting invoice, and refuses odd rows", () => {
    expect(
      licenceAnswer(
        { status: "active", covered_until: "2027-01-31", pauses_after: "2027-02-07", invoice_id: null },
        "x"
      )?.pay_url
    ).toBeNull();
    expect(licenceAnswer({ status: "unpaid", covered_until: null, pauses_after: null }, "x")).toEqual({
      status: "unpaid",
      covered_until: null,
      pauses_after: null,
      pay_url: null
    });
    expect(licenceAnswer({ status: "gone" }, "x")).toBeNull();
    expect(licenceAnswer(null, "x")).toBeNull();
    expect(licenceAnswer({ status: "active", invoice_id: "x", invoice_key: key }, "x")?.pay_url).toBeNull();
  });
});
