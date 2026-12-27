import { describe, expect, it } from "vitest";
import { containerFields, messengerBody } from "@/lib/meta/social";
import { flowMessage, mediaMessage, templateMessage, textMessage } from "@/lib/meta/whatsapp";
import { postProblem } from "@/lib/publishing";
import { campaignValues } from "@/lib/scheduler";

describe("WhatsApp message bodies", () => {
  it("builds text, media and template messages", () => {
    expect(textMessage("919800000001", "Hi")).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "919800000001",
      type: "text",
      text: { body: "Hi" }
    });
    expect(mediaMessage("91", "document", "MEDIA", "Bill", "bill.pdf").document).toEqual({
      id: "MEDIA",
      caption: "Bill",
      filename: "bill.pdf"
    });
    expect(mediaMessage("91", "audio", "MEDIA", "ignored").audio).toEqual({ id: "MEDIA" });
    expect(
      templateMessage("91", "order_update", "en", {
        header: { type: "image", link: "https://files.example/x.jpg" },
        body: ["Customer 1", "Lead 004"]
      }).template
    ).toEqual({
      name: "order_update",
      language: { code: "en" },
      components: [
        { type: "header", parameters: [{ type: "image", image: { link: "https://files.example/x.jpg" } }] },
        {
          type: "body",
          parameters: [
            { type: "text", text: "Customer 1" },
            { type: "text", text: "Lead 004" }
          ]
        }
      ]
    });
    expect(templateMessage("91", "hello", "en", { body: [] }).template).toEqual({
      name: "hello",
      language: { code: "en" }
    });
  });
  it("builds a flow message", () => {
    const message = flowMessage("91", {
      metaId: "FLOW",
      token: "sn_1",
      body: "Book",
      cta: "Open",
      firstScreen: "FORM"
    });
    expect(message.interactive.action.parameters).toEqual({
      flow_message_version: "3",
      flow_token: "sn_1",
      flow_id: "FLOW",
      flow_cta: "Open",
      flow_action: "navigate",
      flow_action_payload: { screen: "FORM" }
    });
  });
});

describe("Messenger and Instagram", () => {
  it("builds replies and private replies", () => {
    expect(messengerBody({ id: "PSID" }, "Hi")).toEqual({
      recipient: { id: "PSID" },
      message: { text: "Hi" },
      messaging_type: "RESPONSE"
    });
    expect(messengerBody({ comment_id: "C1" }, "Hi", { messaging_type: "MESSAGE_TAG", tag: "HUMAN_AGENT" })).toEqual({
      recipient: { comment_id: "C1" },
      message: { text: "Hi" },
      messaging_type: "MESSAGE_TAG",
      tag: "HUMAN_AGENT"
    });
  });
  it("builds Instagram media containers", () => {
    expect(containerFields({ kind: "image", url: "u", caption: "c" })).toEqual({ image_url: "u", caption: "c" });
    expect(containerFields({ kind: "image", url: "u", carouselItem: true })).toEqual({
      image_url: "u",
      is_carousel_item: true
    });
    expect(containerFields({ kind: "video", url: "u", carouselItem: true })).toEqual({
      video_url: "u",
      media_type: "VIDEO",
      is_carousel_item: true
    });
    expect(containerFields({ kind: "reel", url: "u" })).toEqual({ video_url: "u", media_type: "REELS" });
    expect(containerFields({ kind: "story", url: "u", isVideo: false })).toEqual({
      image_url: "u",
      media_type: "STORIES"
    });
    expect(containerFields({ kind: "carousel", children: ["a", "b"], caption: "c" })).toEqual({
      media_type: "CAROUSEL",
      children: "a,b",
      caption: "c"
    });
  });
  it("adds collaborators and the paid partnership label to photos, reels and the carousel itself", () => {
    const collab = { collaborators: ["brandone", "brandtwo"], paidPartnership: true };
    const extra = { collaborators: ["brandone", "brandtwo"], is_paid_partnership: true };
    expect(containerFields({ kind: "image", url: "u", ...collab })).toEqual({ image_url: "u", ...extra });
    expect(containerFields({ kind: "reel", url: "u", ...collab })).toMatchObject(extra);
    expect(containerFields({ kind: "carousel", children: ["a", "b"], ...collab })).toMatchObject(extra);
    expect(containerFields({ kind: "image", url: "u", carouselItem: true, ...collab })).toEqual({
      image_url: "u",
      is_carousel_item: true
    });
    expect(containerFields({ kind: "image", url: "u", collaborators: [], paidPartnership: false })).toEqual({
      image_url: "u"
    });
  });
});

describe("postProblem", () => {
  const jpeg = { path: "a", mime: "image/jpeg" };
  const png = { path: "b", mime: "image/png" };
  const mp4 = { path: "c", mime: "video/mp4" };
  it("checks each channel's rules", () => {
    expect(postProblem("facebook", "text", [], "Hello")).toBe("");
    expect(postProblem("instagram", "text", [], "Hello")).toContain("photo or video");
    expect(postProblem("instagram", "photo", [jpeg], "")).toBe("");
    expect(postProblem("instagram", "photo", [png], "")).toContain("JPEG");
    expect(postProblem("facebook", "photo", [png], "")).toBe("");
    expect(postProblem("facebook", "reel", [mp4], "")).toContain("Instagram only");
    expect(postProblem("facebook", "story", [jpeg], "")).toContain("Instagram only");
    expect(postProblem("instagram", "carousel", [jpeg], "")).toContain("2 to 10");
    expect(postProblem("instagram", "carousel", [jpeg, mp4], "")).toBe("");
    expect(postProblem("facebook", "carousel", [jpeg, mp4], "")).toContain("photos only");
    expect(postProblem("instagram", "photo", [jpeg], "x".repeat(2201))).toContain("2,200");
  });
});

describe("campaignValues", () => {
  it("fills each variable from a column, the name, or fixed words, with a fallback for empty cells", () => {
    const variables = {
      "1": { column: "__name" },
      "2": { column: "Order", text: "your order" },
      "3": { text: " Friday " }
    };
    expect(campaignValues(variables, 3, { name: "Customer 1", values: { Order: "Lead 004" } })).toEqual([
      "Customer 1",
      "Lead 004",
      "Friday"
    ]);
    expect(campaignValues(variables, 3, { name: "", values: { Order: "  " } })).toEqual(["", "your order", "Friday"]);
    expect(campaignValues({}, 2, { name: "x", values: {} })).toEqual(["", ""]);
  });
});
