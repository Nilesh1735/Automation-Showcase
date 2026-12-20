import type { StaffRole } from "@/lib/roles";

/**
 * The orders board's sounds. The alarm is one loud, high beep pattern that repeats while a new order waits. The front
 * desk and managers also hear a bigger sound once, the moment a new order comes in. Owners and managers can switch
 * sound off on their device; on the kitchen's and the front desk's screens it is always on.
 */
export const soundKey = "tablenine.orderSound";

/** Who can switch the sound off, and who hears the new-order sound. */
export function boardSounds(role: StaffRole) {
  return {
    locked: role === "kitchen" || role === "cashier",
    newOrder: role === "cashier" || role === "manager"
  };
}

/** While any new order waits, the alarm repeats this often until staff start it or cancel it. */
export const ringEveryMs = 5000;

/**
 * Whether this device has the alarm on. Only "off" turns it off; the older "on", "simple" and "classy" choices all
 * mean on, and so does nothing saved, so a new device never misses an order. A locked screen can't turn it off.
 */
export function savedSoundOn(stored: string | null, locked = false) {
  if (locked) return true;
  return stored !== "off";
}

/** The board keeps ringing while an order is still new: not yet started in the kitchen, and not cancelled. */
export function needsRinging(orders: readonly { status: string }[]) {
  return orders.some((order) => order.status === "placed");
}

/** Three short, high square-wave beeps, as loud as the browser plays: hard to miss over a busy kitchen. */
export const alarmBeeps = [0, 0.18, 0.36].map((at) => ({ at, length: 0.12, frequency: 2900 }));
const alarmVolume = 0.9;

export function playAlarm(context: AudioContext) {
  const start = context.currentTime;
  for (const beep of alarmBeeps) tone(context, "square", beep.frequency, start + beep.at, beep.length, alarmVolume);
}

/**
 * The new-order sound: three rising notes and a long high one, each a square and a sawtooth wave together for a
 * bigger, fuller sound than the alarm. About 1.4 seconds.
 */
export const newOrderNotes = [
  { at: 0, length: 0.2, frequency: 1320 },
  { at: 0.22, length: 0.2, frequency: 1760 },
  { at: 0.44, length: 0.2, frequency: 2200 },
  { at: 0.7, length: 0.7, frequency: 2640 }
];

export function playNewOrder(context: AudioContext) {
  const start = context.currentTime;
  for (const note of newOrderNotes) {
    tone(context, "square", note.frequency, start + note.at, note.length, alarmVolume / 2);
    tone(context, "sawtooth", note.frequency * 1.5, start + note.at, note.length, alarmVolume / 2);
  }
}

function tone(
  context: AudioContext,
  type: OscillatorType,
  frequency: number,
  at: number,
  length: number,
  volume: number
) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.005);
  gain.gain.setValueAtTime(volume, at + length - 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + length + 0.02);
}
