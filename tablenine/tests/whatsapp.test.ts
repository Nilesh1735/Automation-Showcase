import { afterEach, describe, expect, it, vi } from "vitest";
import { sendWhatsAppBill, sendWhatsAppCode, whatsAppBillMessage, whatsAppCodeMessage } from "@/lib/whatsapp";

describe("whatsAppCodeMessage", () => {
  it("puts the code in the body and the copy-code button, and drops the plus from the number", () => {
    const message = whatsAppCodeMessage("+919000000001", "123456", "tablenine_code", "en");
    expect(message.to).toBe("919000000001");
    expect(message.template.name).toBe("tablenine_code");
    expect(message.template.language.code).toBe("en");
    expect(message.template.components[0]).toEqual({ type: "body", parameters: [{ type: "text", text: "123456" }] });
    expect(message.template.components[1]).toEqual({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: "123456" }]
    });
  });
});

describe("sendWhatsAppCode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does nothing without the Meta settings", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendWhatsAppCode("+919000000001", "123456")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts to the phone number's messages endpoint with the token", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "111");
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendWhatsAppCode("+919000000001", "123456")).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v26.0/111/messages");
    expect(init.headers.Authorization).toBe("Bearer test-token");
  });

  it("reports failure without logging the number or the code", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "111");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 400 })));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendWhatsAppCode("+919000000001", "123456")).toBe(false);
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).not.toContain("9000000001");
    expect(logged).not.toContain("123456");
  });
});

describe("whatsAppBillMessage", () => {
  it("puts the four bill values in the template body, in order", () => {
    const values = ["Chai & Co", "#012", "₹450.50", "https://example.test/o/abc/bill?k=0123"];
    const message = whatsAppBillMessage("+919000000001", values, "tablenine_bill", "en");
    expect(message.to).toBe("919000000001");
    expect(message.template).toEqual({
      name: "tablenine_bill",
      language: { code: "en" },
      components: [{ type: "body", parameters: values.map((text) => ({ type: "text", text })) }]
    });
  });
});

describe("sendWhatsAppBill", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const setUp = () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "111");
    vi.stubEnv("WHATSAPP_BILL_TEMPLATE", "tablenine_bill");
    vi.stubEnv("OTP_MODE", "whatsapp");
  };

  it("does nothing without the bill template", async () => {
    setUp();
    vi.stubEnv("WHATSAPP_BILL_TEMPLATE", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendWhatsAppBill("+919000000001", ["a", "b", "c", "d"])).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does nothing on the showcase, where OTP_MODE is demo", async () => {
    setUp();
    vi.stubEnv("OTP_MODE", "demo");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendWhatsAppBill("+919000000001", ["a", "b", "c", "d"])).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the template, and logs only the status when it fails", async () => {
    setUp();
    vi.stubEnv("WHATSAPP_BILL_TEMPLATE_LANGUAGE", "en_GB");
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendWhatsAppBill("+919000000001", ["Cafe", "#001", "₹10", "https://x.test/bill"])).toBe(false);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.template.name).toBe("tablenine_bill");
    expect(body.template.language.code).toBe("en_GB");
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).not.toContain("9000000001");
    expect(logged).not.toContain("x.test");
  });
});
