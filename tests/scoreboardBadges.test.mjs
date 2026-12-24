import assert from "node:assert/strict";
import test from "node:test";
import { windowBadges } from "../lib/scoreboardBadges.mjs";

const rowsFor = (total, extra = {}) => ["C", "F1", "F2", "G1", "G2", "T1", "T2"].map((slot, i) => ({
  slot, player_id: 1 + i, team_abbr: "TEX", opponent_abbr: "LOU", game_date: "2026-12-05", status: "Final",
  points: i === 0 ? total : 0, played: true, ...extra
}));
const regular = { season_type: "regular", end_date: "2026-12-06" };
const lineups = new Map([[1, rowsFor(80)], [2, rowsFor(70)]]);

test("a live window works out W from the lineups shown", () => {
  const { winners, ow } = windowBadges({ window: regular, cards: [[1, 2]], lineups, today: "2026-12-05", teamCount: 8 });
  assert.deepEqual([...winners], [1]);
  assert.equal(ow.size, 0, "OW needs all eight teams");
});

test("a frozen window uses the recorded result, not a later stat correction, and a member override counts", () => {
  const recorded = { frozen: true, results: [{ team_a: 1, team_b: 2, status: "decided", winner: 2, override_winner: null }], scores: [{ fantasy_team_id: 2, overall_win: true }] };
  const out = windowBadges({ window: regular, cards: [[1, 2]], lineups, today: "2026-12-08", teamCount: 8, recorded });
  assert.deepEqual([...out.winners], [2], "team 1 leads on today's lineups, but the frozen result says team 2");
  assert.deepEqual([...out.ow], [2]);
  const overridden = { ...recorded, results: [{ team_a: 1, team_b: 2, status: "decided", winner: 2, override_winner: 1 }] };
  assert.deepEqual([...windowBadges({ window: regular, cards: [[1, 2]], lineups, today: "2026-12-08", teamCount: 8, recorded: overridden }).winners], [1]);
  const review = { frozen: true, results: [{ team_a: 1, team_b: 2, status: "review", winner: null }], scores: [] };
  assert.equal(windowBadges({ window: regular, cards: [[1, 2]], lineups, today: "2026-12-08", teamCount: 8, recorded: review }).winners.size, 0);
});

test("Christmas and playoffs never show OW, live or frozen", () => {
  const christmas = { season_type: "christmas", end_date: "2026-12-06" };
  const all = new Map([...Array(8).keys()].map((i) => [i + 1, rowsFor(100 - i)]));
  const cards = [[1, 2], [3, 4], [5, 6], [7, 8]];
  assert.equal(windowBadges({ window: christmas, cards, lineups: all, today: "2026-12-08", teamCount: 8 }).ow.size, 0);
  const recorded = { frozen: true, results: [], scores: [{ fantasy_team_id: 1, overall_win: true }] };
  assert.equal(windowBadges({ window: christmas, cards, lineups: all, today: "2026-12-08", teamCount: 8, recorded }).ow.size, 0);
  assert.deepEqual([...windowBadges({ window: regular, cards, lineups: all, today: "2026-12-08", teamCount: 8 }).ow], [1]);
});
