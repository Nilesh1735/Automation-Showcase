/** How the kitchen board sounds a new order: not at all, a plain double beep, or a soft three-note bell. */
export const soundStyles = ["off", "simple", "classy"] as const;
export type SoundStyle = (typeof soundStyles)[number];

export const soundStyleNames: Record<SoundStyle, string> = {
  off: "Off",
  simple: "Simple",
  classy: "Classy"
};

export const soundKey = "tablenine.orderSound";

/** While any new order waits, the sound repeats this often until staff start it or cancel it. */
export const ringEveryMs = 5000;

/** The saved choice. "on" is what the board saved before there was a choice of sound. */
export function savedSoundStyle(stored: string | null): SoundStyle {
  if (stored === "on") return "simple";
  return soundStyles.find((style) => style === stored) ?? "off";
}

/** The board keeps ringing while an order is still new: not yet started in the kitchen, and not cancelled. */
export function needsRinging(orders: readonly { status: string }[]) {
  return orders.some((order) => order.status === "placed");
}

type Note = { frequency: number; at: number; length: number; volume: number; overtone?: number };

/** The notes of each sound, in seconds from the start. */
export const soundNotes: Record<Exclude<SoundStyle, "off">, Note[]> = {
  simple: [
    { frequency: 880, at: 0, length: 0.16, volume: 0.28 },
    { frequency: 880, at: 0.22, length: 0.16, volume: 0.28 }
  ],
  classy: [
    { frequency: 659.25, at: 0, length: 1.1, volume: 0.2, overtone: 2.76 },
    { frequency: 830.61, at: 0.16, length: 1.1, volume: 0.18, overtone: 2.76 },
    { frequency: 987.77, at: 0.32, length: 1.5, volume: 0.18, overtone: 2.76 }
  ]
};

export function playSound(context: AudioContext, style: SoundStyle) {
  if (style === "off") return;
  const start = context.currentTime;
  for (const note of soundNotes[style]) {
    const at = start + note.at;
    const partials = note.overtone ? [1, note.overtone] : [1];
    partials.forEach((ratio, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const peak = index === 0 ? note.volume : note.volume * 0.18;
      oscillator.type = "sine";
      oscillator.frequency.value = note.frequency * ratio;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + (index === 0 ? note.length : note.length * 0.4));
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + note.length + 0.05);
    });
  }
}
