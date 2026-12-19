/**
 * What staff read when the database refuses a change. Refusals raised by TableNine's own functions (SQLSTATE P0001,
 * from `raise exception`) are written for staff and shown; anything else could expose internals, so it isn't.
 */
export function staffMessage(
  error: { code?: string; message?: string } | null | undefined,
  fallback = "That didn't save. Please try again."
) {
  if (error?.code !== "P0001" || !error.message || error.message.length > 200) return fallback;
  return /[.!?]$/.test(error.message) ? error.message : `${error.message}.`;
}
