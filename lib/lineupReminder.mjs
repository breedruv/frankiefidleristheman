// Lineup reminder (tasks/notification-center.md, slice B2). Pure: no database, no network.
import { lockInstant } from "./lineupLock.mjs";

const HOUR_MS = 60 * 60 * 1000;
export const REMINDER_LEAD_HOURS = 5; // 8:00 AM Eastern for the 1:00 PM Eastern lock
const SLOTS = [["center", "C"], ["forward1", "F1"], ["forward2", "F2"], ["guard1", "G1"], ["guard2", "G2"], ["t1", "T1"], ["t2", "T2"]];

/** Slots with no player. A missing lineup row is all seven. */
export function missingSlots(lineup) {
  return SLOTS.filter(([column]) => !lineup?.[`${column}_id`]).map(([, label]) => label);
}

/** The reminder goes out from 8:00 AM ET on the window's first day until the 1:00 PM ET lock, never after it. */
export function reminderOpen(startDate, now = new Date()) {
  const lock = lockInstant(startDate);
  if (lock === null) return false;
  return now.getTime() >= lock - REMINDER_LEAD_HOURS * HOUR_MS && now.getTime() < lock;
}

function untilLock(startDate, now) {
  const minutes = Math.max(0, Math.round((lockInstant(startDate) - now.getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes} min`;
  return minutes % 60 ? `${hours} hr ${minutes % 60} min` : `${hours} hr`;
}

/**
 * Message for one window, or null when nothing needs doing.
 * playing: true (our team has a matchup), false (matchups are set and ours is not in them), null (no matchups set yet).
 */
export function buildReminder({ label, week, startDate, lineup, playing = true }, now = new Date()) {
  if (playing === false) return null;
  const missing = missingSlots(lineup);
  if (!missing.length) return null;
  const state = missing.length === SLOTS.length ? "has no saved lineup" : `is missing ${missing.join(", ")}`;
  return {
    title: "Lineup due at 1:00 PM ET",
    message: `${label || `Week ${week}`} ${state}. Lineups lock at 1:00 PM ET today (in ${untilLock(startDate, now)}). Save it on the Matchup page.${playing === null ? " Matchups for this window are not set yet; ignore this if your team is not playing." : ""}`
  };
}
