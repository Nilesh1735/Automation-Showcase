"use client";

import { Check, Copy, Download } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState, useTransition } from "react";
import { placeName } from "@/lib/core";
import type { DiningTable } from "@/lib/data";
import { newTableCodeAction, setTableActiveAction } from "../../actions";
import { ConfirmDialog } from "../menu/ConfirmDialog";

export function TableCard({ table, url, svg }: { table: DiningTable; url: string; svg: string }) {
  const [png, setPng] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let current = true;
    setPng("");
    QRCode.toDataURL(url, { margin: 2, width: 1024, errorCorrectionLevel: "M" })
      .then((data) => {
        if (current) setPng(data);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [url]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the address and copy it by hand.");
    }
  }

  function toggleActive() {
    setError("");
    startTransition(async () => {
      const result = await setTableActiveAction(table.id, !table.active);
      if (result.error) setError(result.error);
    });
  }

  const name = placeName(table.label, table.pickup, table.room);
  const fileName = `${table.room ? "room" : table.pickup ? "pickup" : "table"}-${table.label.replace(/[^\w-]+/g, "-")}.png`;

  return (
    <article className="card p-4">
      <div className="flex gap-4">
        <div
          role="img"
          aria-label={`QR code for ${name}`}
          className={`size-28 shrink-0 overflow-hidden rounded-lg border border-line bg-white sm:size-32 [&>svg]:size-full ${table.active ? "" : "opacity-40"}`}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG is generated on the server from our own table address
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{name}</h2>
            {table.pickup && <span className="chip">Pickup</span>}
            {table.room && <span className="chip">Room</span>}
            <span className="chip">{table.active ? "Active" : "Inactive"}</span>
          </div>
          <p className="mt-2 break-all text-xs text-muted">{url}</p>
          <button type="button" className="btn btn-ghost btn-small mt-2 min-h-11" onClick={copy}>
            {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {png ? (
          <a href={png} download={fileName} className="btn btn-ghost btn-small min-h-11">
            <Download className="size-4" aria-hidden="true" />
            Download PNG
          </a>
        ) : (
          <button type="button" className="btn btn-ghost btn-small min-h-11" disabled>
            <Download className="size-4" aria-hidden="true" />
            Download PNG
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-small min-h-11" onClick={() => setConfirming(true)}>
          New QR code
        </button>
        <button type="button" className="btn btn-ghost btn-small min-h-11" onClick={toggleActive} disabled={pending}>
          {table.active ? "Deactivate" : "Reactivate"}
        </button>
      </div>

      {error && (
        <p className="mt-3 text-sm text-nonveg" role="alert">
          {error}
        </p>
      )}

      {confirming && (
        <ConfirmDialog
          title={`New QR code for ${name}?`}
          confirmLabel="Make new QR code"
          onClose={() => setConfirming(false)}
          onConfirm={() => newTableCodeAction(table.id)}
        >
          The QR code already printed for {table.room ? "this room" : table.pickup ? "this counter" : "this table"} will
          stop working. You will need to print the new one and put it in its place. Do this only if the old code was
          lost or copied.
        </ConfirmDialog>
      )}
    </article>
  );
}
