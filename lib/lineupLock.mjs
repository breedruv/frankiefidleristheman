// Matchup-page lineup lock: 1:00 PM Eastern on the day the scoring window starts.
// /commissioner has its own lock (windowLock.mjs) and does not use this.
const ZONE = "America/New_York";
const LOCK_HOUR = 13;

const easternOffsetMs = (utcMs) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).formatToParts(new Date(utcMs)).reduce((acc, p) => ({ ...acc, [p.type]: Number(p.value) }), {});
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
};

/** Instant (ms) of 1:00 PM Eastern on a 'YYYY-MM-DD' date, or null if the date is invalid. */
export function lockInstant(startDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(startDate || ""));
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const wallAsUtc = Date.UTC(y, m - 1, d, LOCK_HOUR, 0, 0);
  // Two passes settle the offset around daylight-saving changes.
  let utc = wallAsUtc - easternOffsetMs(wallAsUtc);
  utc = wallAsUtc - easternOffsetMs(utc);
  return utc;
}

/** True once 1:00 PM ET on the window's start date has passed. Unknown window: not locked. */
export function isLineupLocked(startDate, nowMs = Date.now()) {
  const lock = lockInstant(startDate);
  return lock !== null && nowMs >= lock;
}

export function lockLabel(startDate) {
  const lock = lockInstant(startDate);
  if (lock === null) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(lock)) + " ET";
}
