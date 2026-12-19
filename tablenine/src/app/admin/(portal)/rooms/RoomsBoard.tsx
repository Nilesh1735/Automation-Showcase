"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { RoomRow } from "@/lib/admin-data";
import { formatPaise, placeName } from "@/lib/core";
import { checkInAction, newPinAction, showPinAction } from "../../room-actions";
import { ConfirmDialog } from "../menu/ConfirmDialog";
import { Dialog } from "../menu/Dialog";

type View =
  | { kind: "checkin"; room: RoomRow }
  | { kind: "pin"; room: RoomRow; pin: string; fresh: boolean }
  | { kind: "locked"; room: RoomRow }
  | { kind: "newpin"; room: RoomRow; stayId: string };

function sinceText(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit"
  });
}

export function RoomsBoard({ rooms, defaultRatePaise }: { rooms: RoomRow[]; defaultRatePaise: number }) {
  const router = useRouter();
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function showPin(room: RoomRow, stayId: string) {
    setError("");
    start(async () => {
      const result = await showPinAction(stayId);
      if (result.error || !result.value) {
        setError(result.error || "Couldn't show the PIN.");
        return;
      }
      setView(
        result.value.locked ? { kind: "locked", room } : { kind: "pin", room, pin: result.value.pin, fresh: false }
      );
    });
  }

  function close() {
    setView(null);
    router.refresh();
  }

  return (
    <>
      {error && (
        <p className="text-sm text-nonveg" role="alert">
          {error}
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rooms.map((room) => {
          const name = placeName(room.label, false, true);
          const stay = room.stay;
          return (
            <li key={room.id} className={`card flex flex-col gap-3 p-4 ${room.active ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg font-semibold">{name}</h2>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    stay ? "bg-ink text-white" : "bg-soft text-muted"
                  }`}
                >
                  {!room.active ? "Switched off" : stay ? "Occupied" : "Free"}
                </span>
              </div>
              {stay ? (
                <>
                  <div className="text-sm">
                    <p className="font-semibold">{stay.guest_name}</p>
                    <p className="text-muted">Since {sinceText(stay.opened_at)}</p>
                    <p className="mt-1">
                      Room:{" "}
                      {stay.room_rate_paise > 0
                        ? `${room.roomNights} ${room.roomNights === 1 ? "night" : "nights"} x ${formatPaise(stay.room_rate_paise)}`
                        : "not on this bill"}
                    </p>
                    <p>
                      Food: {formatPaise(room.foodPaise)}
                      <span className="text-muted">
                        {" "}
                        ({room.foodCount} {room.foodCount === 1 ? "order" : "orders"})
                      </span>
                    </p>
                    <p className="mt-1">
                      Owed so far: <span className="font-semibold">{formatPaise(room.roomPaise + room.foodPaise)}</span>
                      {room.roomPaise > 0 && <span className="text-muted"> with tax</span>}
                    </p>
                  </div>
                  <div className="mt-auto grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="btn btn-ghost min-h-11"
                      disabled={pending}
                      onClick={() => showPin(room, stay.id)}
                    >
                      Show PIN
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost min-h-11"
                      onClick={() => setView({ kind: "newpin", room, stayId: stay.id })}
                    >
                      New PIN
                    </button>
                    <Link href={`/admin/rooms/${stay.id}`} className="btn btn-primary min-h-11">
                      Room bill
                    </Link>
                    <Link href={`/admin/billing/new?place=${room.id}`} className="btn btn-ghost min-h-11">
                      Add order
                    </Link>
                  </div>
                </>
              ) : room.active ? (
                <button
                  type="button"
                  className="btn btn-primary mt-auto min-h-11"
                  onClick={() => setView({ kind: "checkin", room })}
                >
                  Check in
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {view?.kind === "checkin" && (
        <CheckInDialog
          room={view.room}
          defaultRatePaise={defaultRatePaise}
          onClose={() => setView(null)}
          onDone={close}
        />
      )}
      {view?.kind === "pin" && (
        <Dialog title={`${placeName(view.room.label, false, true)} PIN`} onClose={close}>
          <PinBlock pin={view.pin} />
          <div className="mt-5 flex justify-end">
            <button type="button" className="btn btn-primary min-h-11" onClick={close}>
              Done
            </button>
          </div>
        </Dialog>
      )}
      {view?.kind === "locked" && (
        <Dialog title={`${placeName(view.room.label, false, true)} PIN`} onClose={close}>
          <p className="mt-2 text-sm" role="alert">
            Locked after 5 wrong tries. Make a new PIN.
          </p>
          <div className="mt-5 flex justify-end">
            <button type="button" className="btn btn-primary min-h-11" onClick={close}>
              Done
            </button>
          </div>
        </Dialog>
      )}
      {view?.kind === "newpin" && (
        <ConfirmDialog
          title={`New PIN for ${placeName(view.room.label, false, true)}`}
          confirmLabel="Make new PIN"
          danger={false}
          onClose={() => setView((current) => (current?.kind === "newpin" ? null : current))}
          onConfirm={async () => {
            const result = await newPinAction(view.stayId);
            if (result.error || !result.value) return { error: result.error || "Couldn't make a new PIN." };
            setView({ kind: "pin", room: view.room, pin: result.value.pin, fresh: true });
            return { error: "" };
          }}
        >
          The old PIN stops working.
        </ConfirmDialog>
      )}
    </>
  );
}

function PinBlock({ pin }: { pin: string }) {
  return (
    <div aria-live="polite">
      <p className="mt-4 text-center text-5xl font-bold tracking-widest tabular-nums">PIN {pin}</p>
      <p className="mt-3 text-sm text-muted">
        Give this PIN to the guest. They type it once on their phone to add orders to the room bill.
      </p>
    </div>
  );
}

function CheckInDialog({
  room,
  defaultRatePaise,
  onClose,
  onDone
}: {
  room: RoomRow;
  defaultRatePaise: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [rate, setRate] = useState(String(defaultRatePaise / 100));
  const [error, setError] = useState("");
  const [pin, setPin] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const title = placeName(room.label, false, true);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    start(async () => {
      const result = await checkInAction(room.id, name, phone, rate);
      if (result.error || !result.value) setError(result.error || "Couldn't check in.");
      else setPin(result.value.pin);
    });
  }

  if (pin) {
    return (
      <Dialog title={`${title} checked in`} onClose={onDone}>
        <PinBlock pin={pin} />
        <div className="mt-5 flex justify-end">
          <button type="button" className="btn btn-primary min-h-11" onClick={onDone}>
            Done
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={`Check in ${title}`} onClose={onClose}>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <div>
          <label htmlFor="guest-name" className="text-sm font-medium">
            Guest name
          </label>
          <input
            id="guest-name"
            className="field mt-1"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            required
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="guest-phone" className="text-sm font-medium">
            Phone (optional)
          </label>
          <input
            id="guest-phone"
            className="field mt-1"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            autoComplete="off"
          />
          <p className="mt-1 text-xs text-muted">For your records. Not shared.</p>
        </div>
        <div>
          <label htmlFor="room-rate" className="text-sm font-medium">
            Room price per night (₹)
          </label>
          <input
            id="room-rate"
            className="field mt-1"
            inputMode="decimal"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
            required
            autoComplete="off"
            aria-describedby="room-rate-hint"
          />
          <p id="room-rate-hint" className="mt-1 text-xs text-muted">
            Before tax. Goes on the checkout bill for each night. Enter 0 if you bill the room elsewhere.
          </p>
        </div>
        {error && (
          <p className="text-sm text-nonveg" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn btn-ghost min-h-11" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary min-h-11" disabled={pending || !name.trim() || !rate.trim()}>
            {pending ? "Working…" : "Check in"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
