import assert from "node:assert/strict";
import test from "node:test";
import { clinchedSide, overallWinners, formatSlot, gameState, liveGameCount, starterSummary } from "../lib/scoreboardFocus.mjs";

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
  assert.deepEqual(formatSlot(row), { state: "upcoming", matchup: "TEX vs LOU", status: "Tue 12/1 9PM", points: "—", today: false });
});

test("a live away game shows the clock and points", () => {
  assert.deepEqual(formatSlot({ ...row, is_home: false, status: "2:52 - 2nd", points: 7, played: true }),
    { state: "live", matchup: "TEX @ LOU", status: "Live · 2:52 - 2nd", points: "7", today: false });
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
  const summary = starterSummary(rows);
  assert.deepEqual([summary.total, summary.played, summary.average], [30, 2, 15]);
  assert.equal(starterSummary([]).average, null);
});

test("the average divides by starters who played, even when only one did or one scored zero", () => {
  const oneOfFive = ["C", "F1", "F2", "G1", "G2"].map((slot, i) => ({ slot, points: i ? 0 : 20, played: i === 0 }));
  assert.equal(starterSummary(oneOfFive).average, 20);
  const playedZero = [{ slot: "C", points: 0, played: true }, { slot: "F1", points: 10, played: true }];
  assert.equal(starterSummary(playedZero).average, 5);
});

const slotRow = (slot, status, extra = {}) => ({
  slot, player_id: 1, team_abbr: "TEX", opponent_abbr: "LOU", game_date: "2026-12-05", status, ...extra
});

test("left counts starters with an upcoming or live game, not final, no-game or tiebreaker slots", () => {
  const rows = [
    slotRow("C", "Final"),
    slotRow("F1", "12/5 - 9:00 PM EST"),
    slotRow("F2", "2:52 - 2nd"),
    slotRow("G1", "TBD", { opponent_abbr: null }),
    slotRow("G2", "Postponed"),
    slotRow("T1", "12/5 - 9:00 PM EST")
  ];
  assert.equal(starterSummary(rows).left, 2);
  const summary = starterSummary(rows);
  assert.deepEqual([summary.playing, summary.toPlay], [1, 1]);
});

test("live is true for a live starter or tiebreaker and false otherwise", () => {
  assert.equal(starterSummary([slotRow("C", "Final"), slotRow("T1", "Halftime")]).live, true);
  assert.equal(starterSummary([slotRow("C", "Final"), slotRow("T1", "12/5 - 9:00 PM EST")]).live, false);
  assert.equal(starterSummary([]).live, false);
});

test("the live count is distinct games among lineup players only", () => {
  const a = [slotRow("C", "5:00 - 1st"), slotRow("F1", "Final")];
  const b = [slotRow("G1", "5:00 - 1st", { team_abbr: "LOU", opponent_abbr: "TEX" }), slotRow("G2", "1:00 - 2nd", { team_abbr: "UK", opponent_abbr: "IU" })];
  assert.equal(liveGameCount([a, b]), 2);
  assert.equal(liveGameCount([]), 0);
});

test("a slot is marked today only when its counting game is on that Eastern day", () => {
  assert.equal(formatSlot(row, "2026-12-01").today, true);
  assert.equal(formatSlot(row, "2026-12-02").today, false);
  assert.equal(formatSlot(row).today, false);
  assert.equal(formatSlot({ ...row, opponent_abbr: null }, "2026-12-01").today, false);
  assert.equal(formatSlot({ ...row, player_id: null }, "2026-12-01").today, false);
});

test("a leader with starters still to play has clinched when the other side has none left", () => {
  const starters = (points, statuses) => ["C", "F1", "F2", "G1", "G2"].map((slot, i) => slotRow(slot, statuses[i], { points: points[i], played: statuses[i] === "Final" }));
  const done = starterSummary(starters([20, 20, 20, 20, 20], Array(5).fill("Final")));
  const ahead = starterSummary(starters([30, 30, 30, 30, null], ["Final", "Final", "Final", "Final", "12/5 - 9:00 PM EST"]));
  const behind = starterSummary(starters([5, 5, 5, 5, null], ["Final", "Final", "Final", "Final", "12/5 - 9:00 PM EST"]));
  assert.equal(clinchedSide(done, ahead), "b");
  assert.equal(clinchedSide(ahead, done), "a");
  assert.equal(clinchedSide(done, behind), null, "the side still playing is behind");
  assert.equal(clinchedSide(ahead, behind), null, "both still have starters to play");
  assert.equal(clinchedSide(done, { ...ahead, ready: false }), null, "a missing starter is review, not a clinch");
  assert.equal(clinchedSide({ ...done, total: 100 }, { ...ahead, total: 100 }), null, "equal points keep waiting");
});

test("Overall Win waits for every team's starters, goes to the highest score, and ties go to T1 then T2", () => {
  const tb = (points = 0, done = true, present = true) => ({ points, done, present });
  const sum = (total, left = 0, ready = true, t1 = tb(), t2 = tb()) => ({ total, left, ready, t1, t2 });
  assert.deepEqual([...overallWinners(new Map([[1, sum(70)], [2, sum(112)], [3, sum(90)]]))], [2]);
  assert.equal(overallWinners(new Map([[1, sum(70)], [2, sum(112, 1)]])).size, 0, "a starter still to play");
  assert.equal(overallWinners(new Map([[1, sum(70)], [2, sum(112, 0, false)]])).size, 0, "a missing starter");
  assert.equal(overallWinners(new Map([[1, sum(0)], [2, sum(0)]])).size, 0);
  // Ties
  assert.deepEqual([...overallWinners(new Map([[1, sum(112, 0, true, tb(4))], [2, sum(112, 0, true, tb(9))], [3, sum(90)]]))], [2], "T1 decides");
  assert.deepEqual([...overallWinners(new Map([[1, sum(112, 0, true, tb(4), tb(8))], [2, sum(112, 0, true, tb(4), tb(2))]]))], [1], "T2 decides");
  assert.deepEqual([...overallWinners(new Map([[1, sum(112, 0, true, tb(4), tb(8))], [2, sum(112, 0, true, tb(4), tb(8))]]))], [1, 2], "tied through T2 share it");
  assert.equal(overallWinners(new Map([[1, sum(112, 0, true, tb(4, false))], [2, sum(112, 0, true, tb(9))]])).size, 0, "T1 unfinished");
  assert.equal(overallWinners(new Map([[1, sum(112, 0, true, tb(4, true, false))], [2, sum(112)]])).size, 0, "T1 not saved");
  assert.deepEqual([...overallWinners(new Map([[1, sum(112, 0, true, tb(9), tb(1))], [2, sum(112, 0, true, tb(9), tb(5))], [3, sum(112, 0, true, tb(3))]]))], [2], "three tied: T1 narrows, T2 picks");
  assert.equal(overallWinners(new Map([[1, sum(112, 0, true, tb(9), tb(1, false))], [2, sum(112, 0, true, tb(9), tb(5))]])).size, 0, "T2 unfinished");
});

test("a finished matchup with different totals is a win; equal totals are not", () => {
  const done = (total) => ({ total, left: 0, ready: true });
  assert.equal(clinchedSide(done(90), done(80)), "a");
  assert.equal(clinchedSide(done(80), done(90)), "b");
  assert.equal(clinchedSide(done(80), done(80)), null);
});
