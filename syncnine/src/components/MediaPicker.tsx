"use client";

import { X } from "lucide-react";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { uploadTicketAction } from "@/app/actions/media";
import { browserClient } from "@/lib/supabase/browser";

type Picked = { path: string; mime: string; name: string; preview: string };

/**
 * Chooses files and uploads each one straight to storage, then hands the form their paths in a hidden field (server
 * actions stop at 4 MB, and videos are bigger).
 */
export function MediaPicker({
  name = "media",
  label,
  help,
  accept = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime",
  max = 10
}: {
  name?: string;
  label: string;
  help?: string;
  accept?: string;
  max?: number;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Picked[]>([]);
  const [uploading, setUploading] = useState(0);
  const [message, setMessage] = useState("");

  // Clear the list when the form resets after it worked.
  useEffect(() => {
    const form = input.current?.form;
    const onReset = () => setItems([]);
    form?.addEventListener("reset", onReset);
    return () => form?.removeEventListener("reset", onReset);
  }, []);

  async function onChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).slice(0, Math.max(0, max - items.length));
    event.target.value = "";
    if (files.length === 0) return;
    setMessage("");
    setUploading((count) => count + files.length);
    for (const file of files) {
      try {
        const ticket = await uploadTicketAction(file.type, file.size);
        if ("error" in ticket) {
          setMessage(`${file.name}: ${ticket.error}`);
          continue;
        }
        const { error } = await browserClient()
          .storage.from("media")
          .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: file.type });
        if (error) {
          setMessage(`${file.name} didn't upload. Please try again.`);
          continue;
        }
        const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : "";
        setItems((list) => [...list, { path: ticket.path, mime: file.type, name: file.name, preview }].slice(0, max));
      } catch {
        setMessage(`${file.name} didn't upload. Please try again.`);
      } finally {
        setUploading((count) => count - 1);
      }
    }
  }

  return (
    <div className="anc-fields">
      <label htmlFor={id}>{label}</label>
      <input
        ref={input}
        id={id}
        type="file"
        className="anc-file-input"
        accept={accept}
        multiple={max > 1}
        onChange={(event) => void onChange(event)}
        disabled={items.length >= max}
        aria-describedby={help ? `${id}-help` : undefined}
      />
      {help && (
        <p id={`${id}-help`} className="anc-field-help">
          {help}
        </p>
      )}
      <input
        type="hidden"
        name={name}
        value={JSON.stringify(items.map(({ path, mime, name: file }) => ({ path, mime, name: file })))}
      />
      {uploading > 0 && <input type="hidden" name="uploading" value="1" />}
      <p className={`anc-feedback${message ? " is-error" : ""}`} role="status">
        {uploading > 0 ? `Uploading ${uploading} file${uploading === 1 ? "" : "s"}...` : message}
      </p>
      {items.length > 0 && (
        <ul className="anc-thumbs" aria-label="Chosen files">
          {items.map((item, index) => (
            <li key={item.path} className="anc-chip">
              {item.preview ? (
                // biome-ignore lint/performance/noImgElement: a local preview of the visitor's own file.
                <img src={item.preview} alt="" width={72} height={72} />
              ) : null}
              <span>
                {index + 1}. {item.name}
              </span>
              <button
                type="button"
                className="anc-inline-button"
                onClick={() => setItems((list) => list.filter((other) => other.path !== item.path))}
              >
                <X size={14} aria-hidden="true" />
                <span className="visually-hidden">Remove {item.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
