"use client";

import { Plus, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { MediaPicker } from "@/components/MediaPicker";
import { useFormReset } from "@/components/useFormReset";

type Button = { key: number; type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER"; text: string; value: string };

const variableCount = (text: string) => {
  const numbers = [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => Number(match[1]));
  return numbers.length === 0 ? 0 : Math.min(Math.max(...numbers), 20);
};

const sampleAccept: Record<string, string> = {
  IMAGE: "image/jpeg,image/png",
  VIDEO: "video/mp4",
  DOCUMENT: "application/pdf"
};

/** The new-template fields: header, body with an example per variable, footer and buttons, with a preview. */
export function TemplateBuilder({ languages }: { languages: { code: string; name: string }[] }) {
  const [category, setCategory] = useState("MARKETING");
  const [header, setHeader] = useState("NONE");
  const [headerText, setHeaderText] = useState("");
  const [body, setBody] = useState("");
  const [footer, setFooter] = useState("");
  const [buttons, setButtons] = useState<Button[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const count = variableCount(body);
  const auth = category === "AUTHENTICATION";
  const anchor = useRef<HTMLInputElement>(null);
  useFormReset(
    anchor,
    useCallback(() => {
      setCategory("MARKETING");
      setHeader("NONE");
      setHeaderText("");
      setBody("");
      setFooter("");
      setButtons([]);
    }, [])
  );

  const change = (key: number, patch: Partial<Button>) =>
    setButtons((list) => list.map((button) => (button.key === key ? { ...button, ...patch } : button)));

  return (
    <>
      <div className="anc-field-row">
        <div>
          <label htmlFor="tpl-name">Name</label>
          <input
            ref={anchor}
            id="tpl-name"
            name="name"
            required
            maxLength={512}
            pattern="[a-z0-9_]+"
            placeholder="order_update"
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="tpl-language">Language</label>
          <select id="tpl-language" name="language" defaultValue="en">
            {languages.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tpl-category">Category</label>
          <select
            id="tpl-category"
            name="category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="MARKETING">Marketing</option>
            <option value="UTILITY">Utility</option>
            <option value="AUTHENTICATION">Authentication (one-time codes)</option>
          </select>
        </div>
      </div>
      <p className="anc-field-help">
        Lower-case letters, numbers and underscores. Meta may change the category when it reviews.
      </p>
      {auth ? (
        <p className="anc-field-help">
          Meta writes authentication templates itself: the code, a security line, a 10-minute expiry and a Copy code
          button. They are for one-time codes sent by your own systems, so SyncNine doesn&apos;t send them.
        </p>
      ) : (
        <>
          <label htmlFor="tpl-header">Header</label>
          <select
            id="tpl-header"
            name="header_format"
            value={header}
            onChange={(event) => setHeader(event.target.value)}
          >
            <option value="NONE">None</option>
            <option value="TEXT">Text</option>
            <option value="IMAGE">Photo</option>
            <option value="VIDEO">Video</option>
            <option value="DOCUMENT">PDF</option>
          </select>
          {header === "TEXT" && (
            <>
              <label htmlFor="tpl-header-text">Header text</label>
              <input
                id="tpl-header-text"
                name="header_text"
                maxLength={60}
                value={headerText}
                onChange={(event) => setHeaderText(event.target.value)}
              />
            </>
          )}
          {sampleAccept[header] && (
            <MediaPicker
              key={header}
              name="header_sample"
              max={1}
              accept={sampleAccept[header]}
              label="Sample file for Meta's review"
              help="Each send uses its own file; this one only shows Meta what to expect."
            />
          )}
          <label htmlFor="tpl-body">Body</label>
          <textarea
            id="tpl-body"
            name="body"
            rows={5}
            maxLength={1024}
            required
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Hi {{1}}, your order {{2}} is ready."
            aria-describedby="tpl-body-help"
          />
          <p id="tpl-body-help" className="anc-field-help">
            Use {"{{1}}"}, {"{{2}}"} for details that change with each send. {body.length} of 1,024 characters.
          </p>
          {count > 0 && (
            <div className="anc-field-row">
              {Array.from({ length: count }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: variables are numbered, so the index is the identity.
                <div key={index}>
                  <label htmlFor={`tpl-example-${index}`}>{`Example for {{${index + 1}}}`}</label>
                  <input id={`tpl-example-${index}`} name={`example_${index + 1}`} required maxLength={200} />
                </div>
              ))}
            </div>
          )}
          <label htmlFor="tpl-footer">Footer (optional)</label>
          <input
            id="tpl-footer"
            name="footer"
            maxLength={60}
            value={footer}
            onChange={(event) => setFooter(event.target.value)}
            placeholder="Reply STOP to opt out"
          />
          <fieldset>
            <legend>Buttons (optional, up to 10)</legend>
            {buttons.map((button, index) => (
              <div key={button.key} className="anc-field-row">
                <div>
                  <label htmlFor={`tpl-button-type-${button.key}`}>Button {index + 1}</label>
                  <select
                    id={`tpl-button-type-${button.key}`}
                    name={`button_type_${index}`}
                    value={button.type}
                    onChange={(event) => change(button.key, { type: event.target.value as Button["type"] })}
                  >
                    <option value="QUICK_REPLY">Quick reply</option>
                    <option value="URL">Website</option>
                    <option value="PHONE_NUMBER">Call</option>
                  </select>
                </div>
                <div>
                  <label htmlFor={`tpl-button-text-${button.key}`}>Label</label>
                  <input
                    id={`tpl-button-text-${button.key}`}
                    name={`button_text_${index}`}
                    maxLength={40}
                    value={button.text}
                    onChange={(event) => change(button.key, { text: event.target.value })}
                  />
                </div>
                {button.type !== "QUICK_REPLY" && (
                  <div>
                    <label htmlFor={`tpl-button-value-${button.key}`}>
                      {button.type === "URL" ? "Web address" : "Number with country code"}
                    </label>
                    <input
                      id={`tpl-button-value-${button.key}`}
                      name={`button_value_${index}`}
                      inputMode={button.type === "URL" ? "url" : "tel"}
                      value={button.value}
                      onChange={(event) => change(button.key, { value: event.target.value })}
                      placeholder={button.type === "URL" ? "https://" : "+91"}
                    />
                  </div>
                )}
                <div>
                  <button
                    type="button"
                    className="anc-button anc-button-small anc-button-ghost"
                    onClick={() => setButtons((list) => list.filter((other) => other.key !== button.key))}
                  >
                    <X size={14} aria-hidden="true" />
                    <span>Remove button {index + 1}</span>
                  </button>
                </div>
              </div>
            ))}
            {buttons.length < 10 && (
              <div>
                <button
                  type="button"
                  className="anc-button anc-button-small anc-button-ghost"
                  onClick={() => {
                    setButtons((list) => [...list, { key: nextKey, type: "QUICK_REPLY", text: "", value: "" }]);
                    setNextKey(nextKey + 1);
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>Add a button</span>
                </button>
              </div>
            )}
            <p className="anc-field-help">Quick replies go first. Up to 2 website buttons and 1 call button.</p>
          </fieldset>
          <section className="anc-sample" aria-label="Preview">
            {header === "TEXT" && headerText && <strong>{headerText}</strong>}
            {sampleAccept[header] && (
              <p className="anc-field-help">[{header === "DOCUMENT" ? "PDF" : header.toLowerCase()}]</p>
            )}
            <p>{body || "The message body shows here."}</p>
            {footer && <p className="anc-field-help">{footer}</p>}
            {buttons.some((button) => button.text) && (
              <p className="anc-lead-tags">
                {buttons
                  .filter((button) => button.text)
                  .map((button) => (
                    <span key={button.key} className="anc-pill">
                      {button.text}
                    </span>
                  ))}
              </p>
            )}
          </section>
        </>
      )}
    </>
  );
}
