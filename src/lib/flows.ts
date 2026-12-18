/**
 * WhatsApp Flows built in SyncNine: a form of up to 12 fields on one screen, turned into Flow JSON (version 6.0, no
 * endpoint, so no encryption keys are needed). The answers come back in the completion message, keyed by field name.
 * Pure, so it is unit tested.
 */

export const flowFieldTypes = ["text", "textarea", "number", "email", "phone", "date", "dropdown", "radio"] as const;
export type FlowFieldType = (typeof flowFieldTypes)[number];
export const flowFieldTypeNames: Record<FlowFieldType, string> = {
  text: "Short answer",
  textarea: "Long answer",
  number: "Number",
  email: "Email",
  phone: "Phone number",
  date: "Date",
  dropdown: "Dropdown",
  radio: "Choose one"
};

export const flowCategories = [
  "LEAD_GENERATION",
  "APPOINTMENT_BOOKING",
  "CUSTOMER_SUPPORT",
  "SURVEY",
  "CONTACT_US",
  "SIGN_UP",
  "SIGN_IN",
  "OTHER"
] as const;
export type FlowCategory = (typeof flowCategories)[number];
export const flowCategoryNames: Record<FlowCategory, string> = {
  LEAD_GENERATION: "Lead form",
  APPOINTMENT_BOOKING: "Booking",
  CUSTOMER_SUPPORT: "Support request",
  SURVEY: "Survey",
  CONTACT_US: "Contact us",
  SIGN_UP: "Sign up",
  SIGN_IN: "Sign in",
  OTHER: "Other"
};

export type FlowField = { label: string; type: FlowFieldType; required: boolean; options: string[] };
export type FlowScreen = { title: string; intro: string; button: string; fields: FlowField[] };

const screenId = "FORM";

/** A field's name in the answers: field_1, field_2 ... so labels can change without breaking old answers. */
export const fieldName = (index: number) => `field_${index + 1}`;

export function flowProblem(screen: FlowScreen) {
  if (!screen.title.trim() || screen.title.length > 30) return "Give the form a title of up to 30 characters.";
  if (!screen.button.trim() || screen.button.length > 30) return "Give the button a label of up to 30 characters.";
  if (screen.intro.length > 4096) return "Keep the introduction shorter.";
  if (screen.fields.length === 0) return "Add at least one field.";
  if (screen.fields.length > 12) return "Up to 12 fields.";
  for (const field of screen.fields) {
    if (!field.label.trim() || field.label.length > 30) return "Give every field a label of up to 30 characters.";
    if (!flowFieldTypes.includes(field.type)) return "Choose a type for every field.";
    if ((field.type === "dropdown" || field.type === "radio") && field.options.filter(Boolean).length < 2) {
      return `"${field.label}" needs at least two options.`;
    }
    if (field.options.length > 20) return `"${field.label}" can have up to 20 options.`;
  }
  return "";
}

function component(field: FlowField, index: number) {
  const name = fieldName(index);
  const label = field.label.trim();
  const required = field.required;
  const options = field.options
    .map((option) => option.trim())
    .filter(Boolean)
    .map((title, position) => ({ id: `option_${position + 1}`, title: title.slice(0, 30) }));
  switch (field.type) {
    case "textarea":
      return { type: "TextArea", name, label, required };
    case "number":
    case "email":
    case "phone":
      return { type: "TextInput", name, label, required, "input-type": field.type };
    case "date":
      return { type: "DatePicker", name, label, required };
    case "dropdown":
      return { type: "Dropdown", name, label, required, "data-source": options };
    case "radio":
      return { type: "RadioButtonsGroup", name, label, required, "data-source": options };
    default:
      return { type: "TextInput", name, label, required, "input-type": "text" };
  }
}

/** Flow JSON for a one-screen form whose button completes the flow with every answer. */
export function flowJson(screen: FlowScreen) {
  const children: object[] = [];
  if (screen.intro.trim()) children.push({ type: "TextBody", text: screen.intro.trim() });
  screen.fields.forEach((field, index) => {
    children.push(component(field, index));
  });
  children.push({
    type: "Footer",
    label: screen.button.trim(),
    "on-click-action": {
      name: "complete",
      payload: Object.fromEntries(screen.fields.map((_, index) => [fieldName(index), `\${form.${fieldName(index)}}`]))
    }
  });
  return {
    version: "6.0",
    screens: [
      {
        id: screenId,
        title: screen.title.trim(),
        terminal: true,
        success: true,
        layout: { type: "SingleColumnLayout", children }
      }
    ]
  };
}

export const flowFirstScreen = screenId;

/** Answers from a completed flow, labelled with the form's own field labels and option titles. */
export function labelAnswers(screen: FlowScreen, answers: Record<string, unknown>) {
  const labelled: Record<string, string> = {};
  screen.fields.forEach((field, index) => {
    const raw = answers[fieldName(index)];
    if (raw === undefined || raw === null || raw === "") return;
    let value = String(raw);
    if (field.type === "dropdown" || field.type === "radio") {
      const position = Number(/^option_(\d+)$/.exec(value)?.[1] ?? 0) - 1;
      value = field.options.filter(Boolean)[position] ?? value;
    }
    labelled[field.label] = value.slice(0, 500);
  });
  return labelled;
}

export function isFlowScreen(value: unknown): value is FlowScreen {
  if (!value || typeof value !== "object") return false;
  const screen = value as FlowScreen;
  return (
    typeof screen.title === "string" &&
    typeof screen.intro === "string" &&
    typeof screen.button === "string" &&
    Array.isArray(screen.fields) &&
    screen.fields.every(
      (field) =>
        field &&
        typeof field.label === "string" &&
        flowFieldTypes.includes(field.type) &&
        typeof field.required === "boolean" &&
        Array.isArray(field.options) &&
        field.options.every((option) => typeof option === "string")
    )
  );
}
