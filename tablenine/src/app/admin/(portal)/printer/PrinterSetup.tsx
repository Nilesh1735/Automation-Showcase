"use client";

import { Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { defaultKotPrinter, type KotPrinter, kotPrinterKey, readKotPrinter } from "@/lib/kot";
import { receiptPaperNames, receiptPapers } from "@/lib/receipt-print";
import type { KotOrder } from "../orders/KotTicket";
import { useKotPrint } from "../orders/useKotPrint";

/** A sample ticket for the test print. */
const testOrder: KotOrder = {
  number: 1,
  table_label: "1",
  pickup: false,
  room: false,
  guest_name: "",
  note: "Test note",
  source: "staff",
  created_at: new Date(0).toISOString(),
  order_items: [
    { id: "test-1", name: "Test item", veg: true, unit_price_paise: 0, quantity: 2, choices: "Size: Large" },
    { id: "test-2", name: "Second test item", veg: true, unit_price_paise: 0, quantity: 1, choices: "" }
  ]
};

/** On the kitchen's screens automatic printing is always on; only the paper can change. */
export function PrinterSetup({ kitchen }: { kitchen: boolean }) {
  const [printer, setPrinter] = useState<KotPrinter>(defaultKotPrinter);
  const [origin, setOrigin] = useState("");
  const { node, print } = useKotPrint();

  useEffect(() => {
    setPrinter(readKotPrinter(window.localStorage.getItem(kotPrinterKey), kitchen));
    setOrigin(window.location.origin);
  }, [kitchen]);

  function save(next: KotPrinter) {
    setPrinter(next);
    window.localStorage.setItem(kotPrinterKey, JSON.stringify(next));
  }

  function testPrint() {
    const now = new Date().toISOString();
    print(
      {
        order: { ...testOrder, created_at: now },
        copy: 1,
        printedAt: now,
        test: true
      },
      printer.paper
    );
  }

  return (
    <>
      <section className="card space-y-4 p-4 sm:p-5" aria-labelledby="device-heading">
        <h2 id="device-heading" className="text-lg font-semibold">
          This device
        </h2>
        <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
          <legend className="float-left mr-2 inline-flex min-h-11 items-center p-0 text-sm font-medium">
            Print new orders here by themselves
          </legend>
          {kitchen ? (
            <span className="inline-flex min-h-9 items-center rounded-full border border-line bg-white px-3 text-sm font-medium">
              Always on
            </span>
          ) : (
            [false, true].map((auto) => (
              <button
                key={String(auto)}
                type="button"
                aria-pressed={printer.auto === auto}
                onClick={() => save({ ...printer, auto })}
                className={`btn btn-small min-h-11 ${printer.auto === auto ? "btn-ink" : "btn-ghost"}`}
              >
                {auto ? "On" : "Off"}
              </button>
            ))
          )}
        </fieldset>
        <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
          <legend className="float-left mr-2 inline-flex min-h-11 items-center p-0 text-sm font-medium">
            Paper roll
          </legend>
          {receiptPapers.map((paper) => (
            <button
              key={paper}
              type="button"
              aria-pressed={printer.paper === paper}
              onClick={() => save({ ...printer, paper })}
              className={`btn btn-small min-h-11 ${printer.paper === paper ? "btn-ink" : "btn-ghost"}`}
            >
              {receiptPaperNames[paper]}
            </button>
          ))}
        </fieldset>
        <button type="button" onClick={testPrint} className="btn btn-primary">
          <Printer className="size-4" aria-hidden />
          Print a test KOT
        </button>
        <p className="text-sm text-muted">
          {kitchen
            ? "Always on for the kitchen. Keep the Orders page open on this device and each new order prints once, as it arrives."
            : printer.auto
              ? "On. Keep the Orders page open on this device and each new order prints once, as it arrives."
              : "Off. Staff can still print any order's KOT from the Orders page."}{" "}
          These choices are saved on this device only. If several devices print by themselves, each order still prints
          once.
        </p>
        {node}
      </section>

      <section className="card p-4 sm:p-5" aria-labelledby="pc-heading">
        <h2 id="pc-heading" className="text-lg font-semibold">
          Set up a thermal printer on a Windows computer
        </h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
          <li>
            Connect the printer by USB, network cable or Bluetooth, and install the Windows driver from its maker.
          </li>
          <li>
            In Windows Settings, open Printers, then the printer, then Printing preferences. Choose the 80 mm or 58 mm
            roll and switch on the paper cut if it has one. Then set it as the default printer.
          </li>
          <li>
            Close every Chrome window. Make a desktop shortcut to Chrome and change its Target to:
            <code className="mt-1 block break-all rounded-lg bg-soft px-2 py-1.5 font-mono text-[13px]">
              &quot;C:\Program Files\Google\Chrome\Application\chrome.exe&quot; --kiosk-printing{" "}
              {origin ? `${origin}/admin/orders` : "<this site>/admin/orders"}
            </code>
          </li>
          <li>
            Open TableNine from that shortcut and sign in. On this page, choose the paper, switch printing on and press
            Print a test KOT. It should print straight away, with no print box.
          </li>
          <li>Leave the Orders page open on that computer. Every new order prints as it comes in.</li>
        </ol>
        <p className="mt-3 text-sm text-muted">
          Opened without the shortcut, Chrome shows the print box for each ticket. Press Print, or start Chrome from the
          shortcut again.
        </p>
      </section>

      <section className="card p-4 sm:p-5" aria-labelledby="phone-heading">
        <h2 id="phone-heading" className="text-lg font-semibold">
          On a phone or tablet
        </h2>
        <p className="mt-2 text-sm">
          Use Print KOT on an order. It opens the print box. On Android, install the print app from your printer&apos;s
          maker so a Bluetooth printer shows up there. Phones can&apos;t print without the print box.
        </p>
      </section>
    </>
  );
}
