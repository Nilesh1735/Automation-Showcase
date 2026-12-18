import "server-only";
import { field, isUuid, uploadedFiles } from "@/lib/forms";
import type { TemplateRow } from "@/lib/outbound";
import { signedMediaUrl } from "@/lib/storage";
import { serviceClient } from "@/lib/supabase/server";
import { templateShape } from "@/lib/templates";

/** Reads a template choice and its values from a form. */
export async function readTemplateChoice(form: FormData) {
  const templateId = form.get("template");
  if (!isUuid(templateId)) return { error: "Choose a template." } as const;
  const { data } = await serviceClient()
    .from("templates")
    .select("id, name, language, status, components")
    .eq("id", templateId)
    .maybeSingle();
  if (!data) return { error: "That template wasn't found. Sync templates and try again." } as const;
  const template = data as TemplateRow;
  const shape = templateShape(template.components);
  const body = Array.from({ length: shape.bodyVariables }, (_, index) => field(form, `value_${index + 1}`, 1000));
  if (body.some((value) => !value)) return { error: "Fill in every value." } as const;
  let header: { type: "image" | "video" | "document"; link: string } | undefined;
  if (shape.needsMedia) {
    const [file] = uploadedFiles(form, "header", 1);
    if (!file) return { error: "Choose the header file." } as const;
    const link = await signedMediaUrl(file.path, 86_400);
    if (!link) return { error: "The header file didn't finish uploading. Please choose it again." } as const;
    header = {
      type: shape.headerFormat === "IMAGE" ? "image" : shape.headerFormat === "VIDEO" ? "video" : "document",
      link
    };
  }
  return { template, parameters: { body, header } } as const;
}
