"use client";

import { Plus, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useFormReset } from "@/components/useFormReset";
import { type FlowFieldType, flowCategories, flowCategoryNames, flowFieldTypeNames, flowFieldTypes } from "@/lib/flows";

type Row = { key: number; type: FlowFieldType };

/** The form builder: a title, an introduction, up to 12 fields and the button that sends the answers. */
export function FlowBuilder() {
  const [rows, setRows] = useState<Row[]>([{ key: 0, type: "text" }]);
  const [nextKey, setNextKey] = useState(1);
  const anchor = useRef<HTMLInputElement>(null);
  useFormReset(
    anchor,
    useCallback(() => setRows([{ key: 0, type: "text" }]), [])
  );
  return (
    <>
      <div className="anc-field-row">
        <div>
          <label htmlFor="flow-name">Name (for your team)</label>
          <input ref={anchor} id="flow-name" name="name" required maxLength={80} placeholder="Visit booking" />
        </div>
        <div>
          <label htmlFor="flow-category">Category</label>
          <select id="flow-category" name="category" defaultValue="LEAD_GENERATION">
            {flowCategories.map((category) => (
              <option key={category} value={category}>
                {flowCategoryNames[category]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label htmlFor="flow-title">Title the customer sees</label>
      <input id="flow-title" name="title" required maxLength={30} placeholder="Book a visit" />
      <label htmlFor="flow-intro">Introduction (optional)</label>
      <textarea id="flow-intro" name="intro" rows={2} maxLength={4096} />
      <fieldset>
        <legend>Fields</legend>
        {rows.map((row, index) => (
          <div key={row.key} className="anc-field-row">
            <div>
              <label htmlFor={`flow-label-${row.key}`}>Field {index + 1}</label>
              <input
                id={`flow-label-${row.key}`}
                name={`field_label_${index}`}
                maxLength={30}
                required
                placeholder="Your name"
              />
            </div>
            <div>
              <label htmlFor={`flow-type-${row.key}`}>Type</label>
              <select
                id={`flow-type-${row.key}`}
                name={`field_type_${index}`}
                value={row.type}
                onChange={(event) =>
                  setRows((list) =>
                    list.map((item) =>
                      item.key === row.key ? { ...item, type: event.target.value as FlowFieldType } : item
                    )
                  )
                }
              >
                {flowFieldTypes.map((type) => (
                  <option key={type} value={type}>
                    {flowFieldTypeNames[type]}
                  </option>
                ))}
              </select>
            </div>
            {(row.type === "dropdown" || row.type === "radio") && (
              <div>
                <label htmlFor={`flow-options-${row.key}`}>Options, separated by commas</label>
                <input
                  id={`flow-options-${row.key}`}
                  name={`field_options_${index}`}
                  maxLength={1000}
                  placeholder="Morning, Afternoon"
                />
              </div>
            )}
            <div>
              <label className="anc-check" htmlFor={`flow-required-${row.key}`}>
                <input
                  id={`flow-required-${row.key}`}
                  type="checkbox"
                  name={`field_required_${index}`}
                  defaultChecked
                />
                <span>Required</span>
              </label>
              {rows.length > 1 && (
                <button
                  type="button"
                  className="anc-button anc-button-small anc-button-ghost"
                  onClick={() => setRows((list) => list.filter((item) => item.key !== row.key))}
                >
                  <X size={14} aria-hidden="true" />
                  <span>Remove field {index + 1}</span>
                </button>
              )}
            </div>
          </div>
        ))}
        {rows.length < 12 && (
          <div>
            <button
              type="button"
              className="anc-button anc-button-small anc-button-ghost"
              onClick={() => {
                setRows((list) => [...list, { key: nextKey, type: "text" }]);
                setNextKey(nextKey + 1);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              <span>Add a field</span>
            </button>
          </div>
        )}
      </fieldset>
      <label htmlFor="flow-button">Button label</label>
      <input id="flow-button" name="button" required maxLength={30} defaultValue="Send" />
      <label className="anc-check" htmlFor="flow-publish">
        <input id="flow-publish" type="checkbox" name="publish" />
        <span>Publish now (published forms can&apos;t be edited)</span>
      </label>
    </>
  );
}
