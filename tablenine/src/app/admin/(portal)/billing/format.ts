const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true
});

export function indiaTime(iso: string) {
  return clock.format(new Date(iso));
}
