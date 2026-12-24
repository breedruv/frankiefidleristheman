import assert from "node:assert/strict";
import test from "node:test";
import {
  currentPeriod, groupScoringPeriods, periodName, periodOfWindow, resolvePeriod, unpairedTeams, windowShortName
} from "../lib/scoringPeriods.mjs";

const w = (season_type, week, start_date, end_date, label) => ({ season_type, week, start_date, end_date, label });
const weeks = [
  w("christmas", 3, "2026-12-14", "2026-12-20", "Jeff Crose Memorial - Round 3"),
  w("christmas", 4, "2026-12-21", "2026-12-31", "Jeff Crose Memorial - Round 4"),
  w("regular", 1, "2026-12-21", "2026-12-31", "Regular Season - Week 1"),
  w("christmas", 5, "2027-01-01", "2027-01-03", "Jeff Crose Memorial - Round 5"),
  w("regular", 2, "2027-01-01", "2027-01-03", "Regular Season - Week 2"),
  w("regular", 5, "2027-01-15", "2027-01-17", "Regular Season - Week 5"),
  w("playoffs", 1, "2027-02-22", "2027-02-28", "Playoffs - Semifinals")
];
const periods = groupScoringPeriods(weeks);

test("windows with the same dates share a period, Regular first", () => {
  assert.equal(periods.length, 5);
  const overlap = periods.find((p) => p.key === "2026-12-21");
  assert.deepEqual(overlap.windows.map((x) => [x.season_type, x.week]), [["regular", 1], ["christmas", 4]]);
  assert.equal(periodName(overlap), "Week 1 + Crose Round 4");
});

test("a window alone stays a period of one, in date order", () => {
  assert.deepEqual(periods.map((p) => p.key), ["2026-12-14", "2026-12-21", "2027-01-01", "2027-01-15", "2027-02-22"]);
  assert.equal(periods[0].windows.length, 1);
  assert.equal(periodName(periods[4]), "Playoffs - Semifinals");
});

test("dates that differ do not group, even when they overlap", () => {
  const odd = groupScoringPeriods([w("regular", 1, "2026-12-21", "2026-12-31"), w("christmas", 4, "2026-12-21", "2026-12-30")]);
  assert.equal(odd.length, 2);
});

test("rows without dates are ignored and input order does not matter", () => {
  const shuffled = groupScoringPeriods([...weeks].reverse().concat([{ season_type: "regular", week: 9 }]));
  assert.deepEqual(shuffled.map((p) => p.key), periods.map((p) => p.key));
});

test("short names keep the dates visible", () => {
  assert.equal(windowShortName(weeks[1]), "Crose Round 4");
  assert.equal(windowShortName(weeks[2]), "Week 1");
});

test("today's period, else the next, else the last", () => {
  assert.equal(currentPeriod(periods, "2026-12-22").key, "2026-12-21");
  assert.equal(currentPeriod(periods, "2027-01-08").key, "2027-01-15");
  assert.equal(currentPeriod(periods, "2027-06-01").key, "2027-02-22");
  assert.equal(currentPeriod([], "2026-12-22"), null);
});

test("old links open the period that holds the window and name the competition", () => {
  assert.equal(periodOfWindow(periods, "christmas", 4).key, "2026-12-21");
  const christmas = resolvePeriod(periods, { seasonType: "christmas", week: 4, day: "2027-01-08" });
  assert.deepEqual([christmas.period.key, christmas.openType], ["2026-12-21", "christmas"]);
  const regular = resolvePeriod(periods, { seasonType: "regular", week: "2", day: "2026-12-22" });
  assert.deepEqual([regular.period.key, regular.openType], ["2027-01-01", "regular"]);
});

test("a period key wins; unknown input falls back to today's period", () => {
  assert.equal(resolvePeriod(periods, { periodKey: "2027-01-15", seasonType: "christmas", week: 4, day: "2026-12-22" }).period.key, "2027-01-15");
  assert.equal(resolvePeriod(periods, { periodKey: "nope", day: "2026-12-22" }).period.key, "2026-12-21");
  assert.equal(resolvePeriod(periods, { seasonType: "regular", week: 99, day: "2026-12-22" }).period.key, "2026-12-21");
});

test("a competition with no week opens the current period when it holds it", () => {
  const now = resolvePeriod(periods, { seasonType: "christmas", day: "2026-12-22" });
  assert.deepEqual([now.period.key, now.openType], ["2026-12-21", "christmas"]);
  const later = resolvePeriod(periods, { seasonType: "christmas", day: "2027-01-16" });
  assert.equal(later.period.key, "2026-12-14");
});

test("teams without a pairing are listed in team order", () => {
  assert.deepEqual(unpairedTeams([1, 2, 3, 4, 5, 6, 7, 8], [[1, 3]]), [2, 4, 5, 6, 7, 8]);
  assert.deepEqual(unpairedTeams([1, 2], [[1, 2]]), []);
});
