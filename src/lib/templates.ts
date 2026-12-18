/**
 * WhatsApp message templates: the builder's input turned into Meta's components, the variables a template needs and
 * a plain preview. Pure, so it is unit tested. Limits from Meta's components guide: header text 60 characters with one
 * variable, body 1,024, footer 60 with none, up to 10 buttons (quick replies first, at most 2 URL buttons and 1 phone
 * button), button labels 40.
 */

export type TemplateComponent = {
  type: string;
  format?: string;
  text?: string;
  example?: { header_text?: string[]; body_text?: string[][]; header_handle?: string[] };
  buttons?: {
    type: string;
    text?: string;
    url?: string;
    phone_number?: string;
    otp_type?: string;
    example?: string[] | string;
  }[];
  add_security_recommendation?: boolean;
  code_expiration_minutes?: number;
};

export type HeaderFormat = "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";
export type ButtonInput = { type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER"; text: string; value: string };

export type TemplateInput = {
  name: string;
  language: string;
  category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  headerFormat: HeaderFormat;
  headerText: string;
  headerExample: string;
  /** From the Resumable Upload API, for media headers. */
  headerHandle: string;
  body: string;
  bodyExamples: string[];
  footer: string;
  buttons: ButtonInput[];
};

/** The highest {{n}} in a text. Variables must run 1, 2, 3 ... with none missing. */
export function variableCount(text: string) {
  const numbers = [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => Number(match[1]));
  return numbers.length === 0 ? 0 : Math.max(...numbers);
}

function variablesInOrder(text: string) {
  const numbers = new Set([...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => Number(match[1])));
  const count = variableCount(text);
  for (let index = 1; index <= count; index += 1) if (!numbers.has(index)) return false;
  return true;
}

/** What's wrong with the builder's input, or "" when Meta can be asked to approve it. */
export function templateProblem(input: TemplateInput) {
  if (!/^[a-z0-9_]{1,512}$/.test(input.name)) return "Use lower-case letters, numbers and underscores for the name.";
  if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(input.language)) return "Choose a language.";
  if (input.category === "AUTHENTICATION") return "";
  if (!input.body.trim()) return "Write the message body.";
  if (input.body.length > 1024) return "The body can be at most 1,024 characters.";
  if (!variablesInOrder(input.body)) return "Number the body's variables {{1}}, {{2}}, {{3}} with none missing.";
  const bodyCount = variableCount(input.body);
  if (
    input.bodyExamples.slice(0, bodyCount).some((example) => !example.trim()) ||
    input.bodyExamples.length < bodyCount
  ) {
    return "Give an example for each variable in the body.";
  }
  if (/^\s*\{\{\d+\}\}|\{\{\d+\}\}\s*$/.test(input.body)) return "The body can't start or end with a variable.";
  if (input.headerFormat === "TEXT") {
    if (!input.headerText.trim()) return "Write the header text, or choose no header.";
    if (input.headerText.length > 60) return "The header can be at most 60 characters.";
    // SyncNine fills body variables only, so header text stays fixed.
    if (variableCount(input.headerText) > 0) return "Keep the header text fixed. Put variables in the body.";
  }
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(input.headerFormat) && !input.headerHandle) {
    return "Upload a sample file for the header.";
  }
  if (input.footer.length > 60) return "The footer can be at most 60 characters.";
  if (variableCount(input.footer) > 0) return "The footer can't have variables.";
  const buttons = input.buttons.filter((button) => button.text.trim());
  if (buttons.length > 10) return "Up to 10 buttons.";
  if (buttons.filter((button) => button.type === "URL").length > 2) return "Up to 2 website buttons.";
  if (buttons.filter((button) => button.type === "PHONE_NUMBER").length > 1) return "Up to 1 call button.";
  const firstOther = buttons.findIndex((button) => button.type !== "QUICK_REPLY");
  if (firstOther >= 0 && buttons.slice(firstOther).some((button) => button.type === "QUICK_REPLY")) {
    return "Put quick replies before website and call buttons.";
  }
  for (const button of buttons) {
    if (button.text.length > 40) return "Keep button labels to 40 characters.";
    if (button.type === "URL" && !/^https:\/\/\S+$/.test(button.value)) return "Website buttons need an https address.";
    if (button.type === "URL" && variableCount(button.value) > 0) return "Use a fixed web address for website buttons.";
    if (button.type === "PHONE_NUMBER" && !/^\+?[1-9]\d{7,14}$/.test(button.value.replace(/[\s-]/g, ""))) {
      return "Call buttons need a number with the country code.";
    }
  }
  return "";
}

/** Meta's components for a template, from the builder's input. Call only when templateProblem() is "". */
export function templateComponents(input: TemplateInput): TemplateComponent[] {
  if (input.category === "AUTHENTICATION") {
    // Meta writes the body of an authentication template itself; the code goes in a "Copy code" button.
    return [
      { type: "BODY", add_security_recommendation: true },
      { type: "FOOTER", code_expiration_minutes: 10 },
      { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE", text: "Copy code" }] }
    ];
  }
  const components: TemplateComponent[] = [];
  if (input.headerFormat === "TEXT") {
    components.push({
      type: "HEADER",
      format: "TEXT",
      text: input.headerText,
      ...(variableCount(input.headerText) === 1 ? { example: { header_text: [input.headerExample] } } : {})
    });
  } else if (input.headerFormat !== "NONE") {
    components.push({ type: "HEADER", format: input.headerFormat, example: { header_handle: [input.headerHandle] } });
  }
  const bodyCount = variableCount(input.body);
  components.push({
    type: "BODY",
    text: input.body,
    ...(bodyCount > 0 ? { example: { body_text: [input.bodyExamples.slice(0, bodyCount)] } } : {})
  });
  if (input.footer.trim()) components.push({ type: "FOOTER", text: input.footer.trim() });
  const buttons = input.buttons.filter((button) => button.text.trim());
  if (buttons.length > 0) {
    components.push({
      type: "BUTTONS",
      buttons: buttons.map((button) => {
        if (button.type === "URL") {
          return {
            type: "URL",
            text: button.text.trim(),
            url: button.value,
            ...(variableCount(button.value) > 0 ? { example: [button.value.replace(/\{\{\d+\}\}/g, "example")] } : {})
          };
        }
        if (button.type === "PHONE_NUMBER") {
          return { type: "PHONE_NUMBER", text: button.text.trim(), phone_number: button.value.replace(/[\s+-]/g, "") };
        }
        return { type: "QUICK_REPLY", text: button.text.trim() };
      })
    });
  }
  return components;
}

/** The parts of a stored template that matter when sending it. */
export function templateShape(components: TemplateComponent[]) {
  const header = components.find((component) => component.type === "HEADER");
  const body = components.find((component) => component.type === "BODY");
  const footer = components.find((component) => component.type === "FOOTER");
  const buttons = components.find((component) => component.type === "BUTTONS")?.buttons ?? [];
  const headerFormat = (header?.format ?? "NONE") as HeaderFormat;
  return {
    headerFormat,
    headerText: header?.text ?? "",
    body: body?.text ?? "",
    footer: footer?.text ?? "",
    buttons: buttons.map((button) => button.text ?? "").filter(Boolean),
    bodyVariables: variableCount(body?.text ?? ""),
    needsMedia: headerFormat === "IMAGE" || headerFormat === "VIDEO" || headerFormat === "DOCUMENT",
    /**
     * SyncNine fills a media header and body variables. Templates made elsewhere with header text variables, web
     * address variables or one-time codes need values it doesn't ask for, so they aren't offered for sending.
     */
    sendable:
      variableCount(header?.format === "TEXT" ? (header.text ?? "") : "") === 0 &&
      !buttons.some((button) => button.type === "OTP" || (button.type === "URL" && variableCount(button.url ?? "") > 0))
  };
}

/** The body with its variables filled in, as the customer will see it. */
export function fillTemplateText(text: string, values: string[]) {
  return text.replace(/\{\{\s*(\d+)\s*\}\}/g, (whole, number) => values[Number(number) - 1] ?? whole);
}

export const templateLanguages: { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "en_US", name: "English (US)" },
  { code: "en_GB", name: "English (UK)" },
  { code: "hi", name: "Hindi" },
  { code: "bn", name: "Bengali" },
  { code: "gu", name: "Gujarati" },
  { code: "kn", name: "Kannada" },
  { code: "ml", name: "Malayalam" },
  { code: "mr", name: "Marathi" },
  { code: "pa", name: "Punjabi" },
  { code: "ta", name: "Tamil" },
  { code: "te", name: "Telugu" },
  { code: "ur", name: "Urdu" },
  { code: "ar", name: "Arabic" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "pt_BR", name: "Portuguese (Brazil)" },
  { code: "id", name: "Indonesian" }
];
