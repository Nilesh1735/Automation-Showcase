import { describe, expect, it } from "vitest";
import { type FlowScreen, flowJson, flowProblem, isFlowScreen, labelAnswers } from "@/lib/flows";

const screen: FlowScreen = {
  title: "Book a visit",
  intro: "Tell us when suits you.",
  button: "Send",
  fields: [
    { label: "Name", type: "text", required: true, options: [] },
    { label: "Email", type: "email", required: false, options: [] },
    { label: "Time", type: "radio", required: true, options: ["Morning", "", "Evening"] }
  ]
};

describe("flows", () => {
  it("accepts a good form and explains a bad one", () => {
    expect(flowProblem(screen)).toBe("");
    expect(flowProblem({ ...screen, title: "" })).toContain("title");
    expect(flowProblem({ ...screen, fields: [] })).toContain("at least one field");
    expect(
      flowProblem({ ...screen, fields: [{ label: "Pick", type: "dropdown", required: true, options: ["Only"] }] })
    ).toContain("two options");
  });

  it("writes Flow JSON whose button completes with every answer", () => {
    const json = flowJson(screen);
    expect(json.version).toBe("6.0");
    const [first] = json.screens;
    expect(first).toMatchObject({ id: "FORM", title: "Book a visit", terminal: true, success: true });
    const children = first?.layout.children as Record<string, unknown>[];
    expect(children[0]).toEqual({ type: "TextBody", text: "Tell us when suits you." });
    expect(children[1]).toMatchObject({ type: "TextInput", name: "field_1", "input-type": "text" });
    expect(children[2]).toMatchObject({ type: "TextInput", name: "field_2", "input-type": "email", required: false });
    expect(children[3]).toMatchObject({
      type: "RadioButtonsGroup",
      name: "field_3",
      "data-source": [
        { id: "option_1", title: "Morning" },
        { id: "option_2", title: "Evening" }
      ]
    });
    expect(children[4]).toEqual({
      type: "Footer",
      label: "Send",
      "on-click-action": {
        name: "complete",
        // Flow JSON's own ${form.name} references, not JavaScript template strings.
        payload: Object.fromEntries(["field_1", "field_2", "field_3"].map((name) => [name, `\${form.${name}}`]))
      }
    });
  });

  it("labels answers with the form's own words", () => {
    expect(labelAnswers(screen, { field_1: "Customer 1", field_2: "", field_3: "option_2", flow_token: "x" })).toEqual({
      Name: "Customer 1",
      Time: "Evening"
    });
  });

  it("checks a stored screen's shape", () => {
    expect(isFlowScreen(screen)).toBe(true);
    expect(isFlowScreen({ ...screen, fields: [{ label: "x", type: "colour", required: true, options: [] }] })).toBe(
      false
    );
    expect(isFlowScreen(null)).toBe(false);
  });
});
