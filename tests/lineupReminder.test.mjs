import test from "node:test";
import assert from "node:assert/strict";
import { missingSlots, reminderOpen, buildReminder } from "../lib/lineupReminder.mjs";

const full = { center_id: 1, forward1_id: 2, forward2_id: 3, guard1_id: 4, guard2_id: 5, t1_id: 6, t2_id: 7 };
// Dec. 21, 2026 lock: 1:00 PM EST = 18:00Z. Reminder opens 8:00 AM EST = 13:00Z.

test("missing slots: none, some, and a missing row", () => {
  assert.deepEqual(missingSlots(full), []);
  assert.deepEqual(missingSlots({ ...full, forward2_id: null, t2_id: null }), ["F2", "T2"]);
  assert.equal(missingSlots(null).length, 7);
});

test("the reminder opens at 8:00 AM ET and closes at the lock", () => {
  assert.equal(reminderOpen("2026-12-21", new Date("2026-12-21T12:59:00Z")), false);
  assert.equal(reminderOpen("2026-12-21", new Date("2026-12-21T13:00:00Z")), true);
  assert.equal(reminderOpen("2026-12-21", new Date("2026-12-21T17:59:00Z")), true);
  assert.equal(reminderOpen("2026-12-21", new Date("2026-12-21T18:00:00Z")), false);
  assert.equal(reminderOpen(null, new Date("2026-12-21T15:00:00Z")), false);
});

test("a complete lineup gets no reminder", () => {
  assert.equal(buildReminder({ label: "Round 4", week: 4, startDate: "2026-12-21", lineup: full }, new Date("2026-12-21T15:00:00Z")), null);
});

test("no lineup, and a partly filled one, are described with the time left", () => {
  const now = new Date("2026-12-21T15:30:00Z"); // 10:30 AM ET, 2 hr 30 min to the lock
  const none = buildReminder({ label: "Round 4", week: 4, startDate: "2026-12-21", lineup: null }, now);
  assert.equal(none.title, "Lineup due at 1:00 PM ET");
  assert.match(none.message, /Round 4 has no saved lineup\. Lineups lock at 1:00 PM ET today \(in 2 hr 30 min\)/);
  const partial = buildReminder({ week: 4, startDate: "2026-12-21", lineup: { ...full, guard2_id: null, t1_id: null } }, now);
  assert.match(partial.message, /Week 4 is missing G2, T1\./);
});

test("a team that is not in the window's matchups gets nothing; unset matchups still remind, with a note", () => {
  const now = new Date("2026-12-21T15:30:00Z");
  assert.equal(buildReminder({ week: 4, startDate: "2026-12-21", lineup: null, playing: false }, now), null);
  const unset = buildReminder({ week: 4, startDate: "2026-12-21", lineup: null, playing: null }, now);
  assert.match(unset.message, /Matchups for this window are not set yet; ignore this if your team is not playing\./);
  assert.doesNotMatch(buildReminder({ week: 4, startDate: "2026-12-21", lineup: null, playing: true }, now).message, /not set yet/);
});

test("whole hours read cleanly", () => {
  assert.match(buildReminder({ week: 1, startDate: "2026-12-21", lineup: null }, new Date("2026-12-21T15:00:00Z")).message, /\(in 3 hr\)/);
});
