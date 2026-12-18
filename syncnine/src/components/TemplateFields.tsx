"use client";

import { useCallback, useId, useRef, useState } from "react";
import { MediaPicker } from "@/components/MediaPicker";
import { useFormReset } from "@/components/useFormReset";
import type { TemplateOption } from "@/lib/template-options";

const headerAccept: Record<string, string> = {
  IMAGE: "image/jpeg,image/png",
  VIDEO: "video/mp4",
  DOCUMENT: "application/pdf"
};

/** Picks an approved template and asks for its values: one per body variable, and a file for a media header. */
export function TemplateFields({ templates, label = "Template" }: { templates: TemplateOption[]; label?: string }) {
  const id = useId();
  const [chosen, setChosen] = useState(templates[0]?.id ?? "");
  const [values, setValues] = useState<string[]>([]);
  const anchor = useRef<HTMLSelectElement>(null);
  useFormReset(
    anchor,
    useCallback(() => setValues([]), [])
  );
  const template = templates.find((item) => item.id === chosen);
  if (!template) return null;
  const preview = template.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (whole, number) => values[Number(number) - 1] || whole);
  return (
    <>
      <div className="anc-fields">
        <label htmlFor={`${id}-template`}>{label}</label>
        <select
          ref={anchor}
          id={`${id}-template`}
          name="template"
          value={chosen}
          onChange={(event) => {
            setChosen(event.target.value);
            setValues([]);
          }}
        >
          {templates.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} ({item.language})
            </option>
          ))}
        </select>
      </div>
      {template.bodyVariables > 0 && (
        <div className="anc-field-row">
          {Array.from({ length: template.bodyVariables }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: variables are numbered, so the index is the identity.
            <div className="anc-fields" key={`${template.id}-${index}`}>
              <label htmlFor={`${id}-value-${index}`}>{`Value for {{${index + 1}}}`}</label>
              <input
                id={`${id}-value-${index}`}
                name={`value_${index + 1}`}
                required
                maxLength={1000}
                value={values[index] ?? ""}
                onChange={(event) => {
                  const next = [...values];
                  next[index] = event.target.value;
                  setValues(next);
                }}
              />
            </div>
          ))}
        </div>
      )}
      {headerAccept[template.headerFormat] && (
        <MediaPicker
          key={template.id}
          name="header"
          max={1}
          accept={headerAccept[template.headerFormat]}
          label={`Header ${template.headerFormat === "DOCUMENT" ? "PDF" : template.headerFormat.toLowerCase()}`}
        />
      )}
      <p className="anc-field-help">
        <span className="anc-label">Preview: </span>
        {preview}
      </p>
    </>
  );
}
