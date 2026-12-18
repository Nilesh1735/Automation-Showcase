import type { TemplateComponent } from "@/lib/templates";
import { templateShape } from "@/lib/templates";

/** What a template picker needs to know about each approved, sendable template. */
export type TemplateOption = {
  id: string;
  name: string;
  language: string;
  body: string;
  bodyVariables: number;
  headerFormat: string;
};

export function templateOptions(
  rows: { id: string; name: string; language: string; category: string; status: string; components: unknown }[]
): TemplateOption[] {
  return rows
    .filter((row) => row.status === "APPROVED" && row.category !== "AUTHENTICATION")
    .map((row) => ({
      row,
      shape: templateShape((Array.isArray(row.components) ? row.components : []) as TemplateComponent[])
    }))
    .filter(({ shape }) => shape.sendable)
    .map(({ row, shape }) => ({
      id: row.id,
      name: row.name,
      language: row.language,
      body: shape.body,
      bodyVariables: shape.bodyVariables,
      headerFormat: shape.headerFormat
    }));
}
