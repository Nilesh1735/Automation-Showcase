"use client";

import { type ChangeEvent, useCallback, useId, useMemo, useRef, useState } from "react";
import { MediaPicker } from "@/components/MediaPicker";
import { useFormReset } from "@/components/useFormReset";
import { guessColumns, normalizePhone, parseCsv, parsePastedNumbers } from "@/lib/domain";
import type { TemplateOption } from "@/lib/template-options";

type Recipient = { phone: string; name: string; values: Record<string, string> };

const headerAccept: Record<string, string> = {
  IMAGE: "image/jpeg,image/png",
  VIDEO: "video/mp4",
  DOCUMENT: "application/pdf"
};

/**
 * The three steps: name and template, then people from a CSV file (with column choices) or pasted numbers, then
 * the values for each variable and when to send.
 */
export function CampaignBuilder({ templates, defaultTime }: { templates: TemplateOption[]; defaultTime: string }) {
  const id = useId();
  const anchor = useRef<HTMLInputElement>(null);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [source, setSource] = useState<"csv" | "paste">("csv");
  const [csv, setCsv] = useState<{ columns: string[]; rows: string[][]; file: string } | null>(null);
  const [phoneColumn, setPhoneColumn] = useState(0);
  const [nameColumn, setNameColumn] = useState(-1);
  const [pasted, setPasted] = useState("");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [fileError, setFileError] = useState("");
  const template = templates.find((item) => item.id === templateId);

  useFormReset(
    anchor,
    useCallback(() => {
      setCsv(null);
      setPasted("");
      setWhen("now");
    }, [])
  );

  const recipients = useMemo<Recipient[]>(() => {
    if (source === "paste") return parsePastedNumbers(pasted).good.map((phone) => ({ phone, name: "", values: {} }));
    if (!csv) return [];
    const seen = new Set<string>();
    const list: Recipient[] = [];
    for (const row of csv.rows) {
      const phone = normalizePhone(row[phoneColumn] ?? "");
      if (!phone || seen.has(phone)) continue;
      seen.add(phone);
      const values: Record<string, string> = {};
      csv.columns.forEach((column, index) => {
        values[column] = row[index] ?? "";
      });
      list.push({ phone, name: nameColumn >= 0 ? (row[nameColumn] ?? "") : "", values });
    }
    return list;
  }, [source, pasted, csv, phoneColumn, nameColumn]);

  const rejected =
    source === "paste" ? parsePastedNumbers(pasted).bad.length : csv ? csv.rows.length - recipients.length : 0;

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setFileError("");
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFileError("Use a CSV file up to 5 MB (about 10,000 people).");
      return;
    }
    const parsed = parseCsv(await file.text());
    if (parsed.columns.length === 0 || parsed.rows.length === 0) {
      setFileError("That file has no rows. Save the spreadsheet as CSV with a header row.");
      return;
    }
    const guess = guessColumns(parsed.columns);
    setCsv({ ...parsed, file: file.name });
    setPhoneColumn(guess.phone);
    setNameColumn(guess.name);
  }

  if (!template) return null;
  const columns = source === "csv" && csv ? csv.columns : [];

  return (
    <>
      <fieldset>
        <legend>1. Name and template</legend>
        <label htmlFor={`${id}-name`}>Campaign name</label>
        <input ref={anchor} id={`${id}-name`} name="name" required maxLength={80} placeholder="December offer" />
        <label htmlFor={`${id}-template`}>Template</label>
        <select
          id={`${id}-template`}
          name="template"
          value={templateId}
          onChange={(event) => setTemplateId(event.target.value)}
        >
          {templates.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} ({item.language})
            </option>
          ))}
        </select>
        <p className="anc-field-help">{template.body}</p>
      </fieldset>
      <fieldset>
        <legend>2. People</legend>
        <div className="anc-choice">
          <label className="anc-check">
            <input type="radio" name="people_source" checked={source === "csv"} onChange={() => setSource("csv")} />
            <span>Upload a CSV file</span>
          </label>
          <label className="anc-check">
            <input type="radio" name="people_source" checked={source === "paste"} onChange={() => setSource("paste")} />
            <span>Paste numbers</span>
          </label>
        </div>
        {source === "csv" ? (
          <>
            <label htmlFor={`${id}-file`}>CSV file with a header row</label>
            <input
              id={`${id}-file`}
              type="file"
              className="anc-file-input"
              accept=".csv,text/csv"
              onChange={(event) => void onFile(event)}
            />
            <p className="anc-field-help">
              From Excel or Google Sheets: File, Save as (or Download), CSV. Numbers need their country code.
            </p>
            {fileError && (
              <p className="anc-feedback is-error" role="alert">
                {fileError}
              </p>
            )}
            {csv && (
              <div className="anc-field-row">
                <div>
                  <label htmlFor={`${id}-phone-col`}>Number column</label>
                  <select
                    id={`${id}-phone-col`}
                    value={phoneColumn}
                    onChange={(event) => setPhoneColumn(Number(event.target.value))}
                  >
                    {csv.columns.map((column, index) => (
                      <option key={column} value={index}>
                        {column}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${id}-name-col`}>Name column</label>
                  <select
                    id={`${id}-name-col`}
                    value={nameColumn}
                    onChange={(event) => setNameColumn(Number(event.target.value))}
                  >
                    <option value={-1}>None</option>
                    {csv.columns.map((column, index) => (
                      <option key={column} value={index}>
                        {column}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <label htmlFor={`${id}-paste`}>Numbers, one per line or separated by commas</label>
            <textarea
              id={`${id}-paste`}
              rows={6}
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              placeholder="919876543210"
            />
          </>
        )}
        <p className="anc-field-help" role="status">
          {recipients.length} {recipients.length === 1 ? "person" : "people"} ready
          {rejected > 0 ? `, ${rejected} skipped (no valid number or a repeat)` : ""}. People who opted out are skipped
          when it sends.
        </p>
        <input type="hidden" name="recipients" value={JSON.stringify(recipients.slice(0, 10_000))} />
      </fieldset>
      <fieldset>
        <legend>3. Values and time</legend>
        {template.bodyVariables === 0 && <p className="anc-field-help">This template has no values to fill.</p>}
        {Array.from({ length: template.bodyVariables }, (_, index) => index + 1).map((number) => (
          <VariableSource key={`${template.id}-${number}`} index={number} columns={columns} />
        ))}
        {headerAccept[template.headerFormat] && (
          <MediaPicker
            key={template.id}
            name="header"
            max={1}
            accept={headerAccept[template.headerFormat]}
            label="Header file"
          />
        )}
        <div className="anc-choice">
          <label className="anc-check">
            <input type="radio" name="when" value="now" checked={when === "now"} onChange={() => setWhen("now")} />
            <span>Send now</span>
          </label>
          <label className="anc-check">
            <input
              type="radio"
              name="when"
              value="later"
              checked={when === "later"}
              onChange={() => setWhen("later")}
            />
            <span>Schedule</span>
          </label>
        </div>
        {when === "later" && (
          <>
            <label htmlFor={`${id}-at`}>Send at (your time zone)</label>
            <input id={`${id}-at`} type="datetime-local" name="send_at" defaultValue={defaultTime} required />
          </>
        )}
        <p className="anc-field-help">
          Meta charges for each template message delivered, at its rates for the category and country.
        </p>
      </fieldset>
    </>
  );
}

function VariableSource({ index, columns }: { index: number; columns: string[] }) {
  const id = useId();
  const [source, setSource] = useState(columns.length > 0 ? "__name" : "__text");
  return (
    <div className="anc-field-row">
      <div>
        <label htmlFor={`${id}-source`}>{`{{${index}}} comes from`}</label>
        <select
          id={`${id}-source`}
          name={`source_${index}`}
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          <option value="__text">The same words for everyone</option>
          <option value="__name">Each person&apos;s name</option>
          {columns.map((column) => (
            <option key={column} value={column}>
              Column: {column}
            </option>
          ))}
        </select>
      </div>
      {source === "__text" ? (
        <div>
          <label htmlFor={`${id}-text`}>{`Words for {{${index}}}`}</label>
          <input id={`${id}-text`} name={`text_${index}`} maxLength={500} required />
        </div>
      ) : (
        <div>
          <label htmlFor={`${id}-fallback`}>If a cell is empty, use</label>
          <input id={`${id}-fallback`} name={`text_${index}`} maxLength={500} placeholder="there" />
        </div>
      )}
    </div>
  );
}
