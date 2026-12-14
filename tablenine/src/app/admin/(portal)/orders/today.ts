const istOffsetMs = 5.5 * 60 * 60 * 1000;

/** The start of today in India (Asia/Kolkata) as an ISO timestamp. */
export function startOfTodayIST(now = Date.now()) {
  const shifted = now + istOffsetMs;
  const dayStart = shifted - (shifted % (24 * 60 * 60 * 1000));
  return new Date(dayStart - istOffsetMs).toISOString();
}
