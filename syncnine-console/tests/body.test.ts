import { describe, expect, it } from "vitest";
import { readCappedText } from "@/lib/body";

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("https://tablenine.test/api/razorpay/webhook", { method: "POST", body, headers });

describe("readCappedText", () => {
  it("reads a body within the limit", async () => {
    expect(await readCappedText(post('{"event":"payment.captured"}'), 1024)).toBe('{"event":"payment.captured"}');
  });

  it("refuses a declared size over the limit without reading the body", async () => {
    const request = post("x".repeat(10), { "content-length": "999999" });
    expect(await readCappedText(request, 1024)).toBeNull();
    expect(request.bodyUsed).toBe(false);
  });

  it("stops reading a body that turns out larger than it said", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(512));
        if (pulled > 100) controller.close();
      }
    });
    const request = new Request("https://tablenine.test/", {
      method: "POST",
      body: stream,
      duplex: "half"
    } as RequestInit);
    expect(await readCappedText(request, 2048)).toBeNull();
    expect(pulled).toBeLessThan(10);
  });
});
