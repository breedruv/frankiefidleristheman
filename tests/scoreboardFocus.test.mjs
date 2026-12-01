import assert from "node:assert/strict";
import test from "node:test";
import { formatSlot, gameState, starterSummary } from "../lib/scoreboardFocus.mjs";

const row = {
  player_id: 1, team_abbr: "TEX", opponent_abbr: "LOU", is_home: true, played: false,
  game_date: "2026-12-01", game_datetime: "2026-12-02T02:00:00+00:00", status: "12/1 - 9:00 PM EST", points: null
};

test("reads ESPN status text, including live clocks", () => {
  assert.equal(gameState("Final/2OT"), "final");
  assert.equal(gameState("2:52 - 2nd"), "live");
  assert.equal(gameState("Halftime"), "live");
  assert.equal(gameState("12/1 - 9:00 PM EST"), "upcoming");
  assert.equal(gameState("TBD"), "upcoming");
  assert.equal(gameState("Postponed"), "off");
});

test("an upcoming slot shows the opponent and Eastern tip time", () => {
  assert.deepEqual(formatSlot(row), { state: "upcoming", matchup: "TEX vs LOU", status: "Tue 12/1 9PM", points: "—" });
});

test("a live away game shows the clock and points", () => {
  assert.deepEqual(formatSlot({ ...row, is_home: false, status: "2:52 - 2nd", points: 7, played: true }),
    { state: "live", matchup: "TEX @ LOU", status: "Live · 2:52 - 2nd", points: "7" });
});

test("a final box score without playing time is marked DNP; missing stats are not", () => {
  assert.equal(formatSlot({ ...row, status: "Final", points: 0 }).status, "Final · DNP");
  assert.equal(formatSlot({ ...row, status: "Final" }).status, "Final");
});

test("empty slots and players without a game say so", () => {
  assert.equal(formatSlot({}).status, "No player");
  assert.equal(formatSlot({ ...row, opponent_abbr: null }).status, "No game");
});

test("the total is the starting five and the average counts only starters who played", () => {
  const rows = [
    { slot: "C", points: 20, played: true },
    { slot: "F1", points: 10, played: true },
    { slot: "F2", points: 0, played: false },
    { slot: "G1", points: null, played: null },
    { slot: "T1", points: 50, played: true }
  ];
  assert.deepEqual(starterSummary(rows), { total: 30, played: 2, average: 15 });
  assert.equal(starterSummary([]).average, null);
});
