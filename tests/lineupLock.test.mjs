import test from "node:test";
import assert from "node:assert/strict";
import { lockInstant, isLineupLocked, lockLabel } from "../lib/lineupLock.mjs";

test("lock is 1:00 PM Eastern on the start date (EST, Christmas Round 1)", () => {
  assert.equal(new Date(lockInstant("2026-11-30")).toISOString(), "2026-11-30T18:00:00.000Z");
});

test("lock uses daylight time in summer and across the spring change", () => {
  assert.equal(new Date(lockInstant("2027-03-14")).toISOString(), "2027-03-14T17:00:00.000Z");
  assert.equal(new Date(lockInstant("2027-03-13")).toISOString(), "2027-03-13T18:00:00.000Z");
  assert.equal(new Date(lockInstant("2026-11-01")).toISOString(), "2026-11-01T18:00:00.000Z");
});

test("locked only from the lock instant on", () => {
  const lock = lockInstant("2026-12-21");
  assert.equal(isLineupLocked("2026-12-21", lock - 1), false);
  assert.equal(isLineupLocked("2026-12-21", lock), true);
  assert.equal(isLineupLocked("2026-12-21", lock + 86400000), true);
});

test("unknown window is not locked", () => {
  assert.equal(isLineupLocked(null), false);
  assert.equal(isLineupLocked("nope"), false);
  assert.equal(lockLabel(null), "");
});

test("label names the Eastern time", () => {
  assert.equal(lockLabel("2026-12-21"), "Mon, Dec 21, 1:00 PM ET");
});
