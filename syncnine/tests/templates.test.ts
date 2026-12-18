import { describe, expect, it } from "vitest";
import { templateOptions } from "@/lib/template-options";
import {
  fillTemplateText,
  type TemplateInput,
  templateComponents,
  templateProblem,
  templateShape,
  variableCount
} from "@/lib/templates";

const base: TemplateInput = {
  name: "order_update",
  language: "en",
  category: "UTILITY",
  headerFormat: "NONE",
  headerText: "",
  headerExample: "",
  headerHandle: "",
  body: "Hi {{1}}, your order {{2}} is ready.",
  bodyExamples: ["Customer 1", "Lead 004"],
  footer: "",
  buttons: []
};

describe("templateProblem", () => {
  it("accepts a good template", () => {
    expect(templateProblem(base)).toBe("");
  });
  it("checks names, variables and examples", () => {
    expect(templateProblem({ ...base, name: "Order Update" })).toContain("lower-case");
    expect(templateProblem({ ...base, body: "Hi {{1}}, order {{3}} ready." })).toContain("none missing");
    expect(templateProblem({ ...base, bodyExamples: ["Customer 1"] })).toContain("example");
    expect(templateProblem({ ...base, body: "{{1}} is ready.", bodyExamples: ["x"] })).toContain("start or end");
  });
  it("keeps header text and web addresses fixed, since only body variables are filled", () => {
    expect(templateProblem({ ...base, headerFormat: "TEXT", headerText: "Hi {{1}}" })).toContain("fixed");
    expect(
      templateProblem({ ...base, buttons: [{ type: "URL", text: "Track", value: "https://example.com/{{1}}" }] })
    ).toContain("fixed web address");
  });
  it("checks buttons", () => {
    const url = { type: "URL" as const, text: "Visit", value: "https://example.com" };
    const reply = { type: "QUICK_REPLY" as const, text: "Yes", value: "" };
    expect(templateProblem({ ...base, buttons: [url, reply] })).toContain("quick replies before");
    expect(templateProblem({ ...base, buttons: [url, url, url] })).toContain("2 website");
    expect(templateProblem({ ...base, buttons: [{ ...url, value: "http://example.com" }] })).toContain("https");
    expect(
      templateProblem({ ...base, buttons: [{ type: "PHONE_NUMBER", text: "Call", value: "+91 98000 00001" }] })
    ).toBe("");
  });
  it("needs a sample file for media headers", () => {
    expect(templateProblem({ ...base, headerFormat: "IMAGE" })).toContain("sample file");
    expect(templateProblem({ ...base, headerFormat: "IMAGE", headerHandle: "4::aW1hZ2U=" })).toBe("");
  });
});

describe("templateComponents and templateShape", () => {
  it("builds Meta's components with examples", () => {
    const components = templateComponents({
      ...base,
      headerFormat: "IMAGE",
      headerHandle: "HANDLE",
      footer: "Reply STOP to opt out",
      buttons: [{ type: "PHONE_NUMBER", text: "Call", value: "+91 98000 00001" }]
    });
    expect(components).toEqual([
      { type: "HEADER", format: "IMAGE", example: { header_handle: ["HANDLE"] } },
      { type: "BODY", text: base.body, example: { body_text: [["Customer 1", "Lead 004"]] } },
      { type: "FOOTER", text: "Reply STOP to opt out" },
      { type: "BUTTONS", buttons: [{ type: "PHONE_NUMBER", text: "Call", phone_number: "919800000001" }] }
    ]);
    const shape = templateShape(components);
    expect(shape).toMatchObject({ headerFormat: "IMAGE", bodyVariables: 2, needsMedia: true, sendable: true });
  });
  it("lets Meta write authentication templates", () => {
    expect(templateComponents({ ...base, category: "AUTHENTICATION" })[0]).toEqual({
      type: "BODY",
      add_security_recommendation: true
    });
  });
  it("marks templates made elsewhere that need values SyncNine doesn't ask for", () => {
    expect(
      templateShape([
        { type: "HEADER", format: "TEXT", text: "Hi {{1}}" },
        { type: "BODY", text: "x" }
      ]).sendable
    ).toBe(false);
    expect(
      templateShape([
        { type: "BODY", text: "x" },
        { type: "BUTTONS", buttons: [{ type: "URL", url: "https://a.b/{{1}}" }] }
      ]).sendable
    ).toBe(false);
    expect(templateShape([{ type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE" }] }]).sendable).toBe(
      false
    );
  });
  it("fills the preview", () => {
    expect(variableCount("{{1}} and {{ 3 }}")).toBe(3);
    expect(fillTemplateText(base.body, ["Customer 1"])).toBe("Hi Customer 1, your order {{2}} is ready.");
  });
});

describe("templateOptions", () => {
  it("offers approved, sendable, non-authentication templates only", () => {
    const body = [{ type: "BODY", text: "Hi {{1}}" }];
    const options = templateOptions([
      { id: "1", name: "ok", language: "en", category: "UTILITY", status: "APPROVED", components: body },
      { id: "2", name: "pending", language: "en", category: "UTILITY", status: "PENDING", components: body },
      { id: "3", name: "otp", language: "en", category: "AUTHENTICATION", status: "APPROVED", components: body },
      {
        id: "4",
        name: "header_var",
        language: "en",
        category: "MARKETING",
        status: "APPROVED",
        components: [{ type: "HEADER", format: "TEXT", text: "{{1}}" }, ...body]
      },
      { id: "5", name: "broken", language: "en", category: "UTILITY", status: "APPROVED", components: null }
    ]);
    expect(options.map((option) => option.name)).toEqual(["ok", "broken"]);
    expect(options[0]).toMatchObject({ bodyVariables: 1, headerFormat: "NONE" });
  });
});
