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

test("a final game with live-feed points but no box score does not give a W (has_box false)", () => {
  const noBox = new Map([[1, rowsFor(80, { has_box: false })], [2, rowsFor(70, { has_box: false })]]);
  const out = windowBadges({ window: regular, cards: [[1, 2]], lineups: noBox, today: "2026-12-05", teamCount: 8 });
  assert.equal(out.winners.size, 0);
  const withBox = new Map([[1, rowsFor(80, { has_box: true })], [2, rowsFor(70, { has_box: true })]]);
  assert.deepEqual([...windowBadges({ window: regular, cards: [[1, 2]], lineups: withBox, today: "2026-12-05", teamCount: 8 }).winners], [1]);
});

test("a member override on a live window counts over the computed W", () => {
  const recorded = { frozen: false, results: [{ team_a: 1, team_b: 2, status: "decided", winner: 1, override_winner: 2 }], scores: [] };
  const out = windowBadges({ window: regular, cards: [[1, 2]], lineups, today: "2026-12-05", teamCount: 8, recorded });
  assert.deepEqual([...out.winners], [2]);
});

test("a frozen window whose record could not be read shows no badges instead of recalculating", () => {
  const recorded = { frozen: true, failed: true, results: [], scores: [] };
  const out = windowBadges({ window: regular, cards: [[1, 2]], lineups, today: "2026-12-08", teamCount: 8, recorded });
  assert.equal(out.winners.size, 0);
  assert.equal(out.ow.size, 0);
});

test("a recorded win does not carry to a different pairing of the same team", () => {
  const recorded = { frozen: true, results: [
    { team_a: 1, team_b: 2, status: "decided", winner: 1, override_winner: null },
    { team_a: 1, team_b: 3, status: "review", winner: null, override_winner: null }
  ], scores: [] };
  const out = windowBadges({ window: regular, cards: [[1, 3]], lineups, today: "2026-12-08", teamCount: 8, recorded });
  assert.equal(out.winners.size, 0, "1v3 needs review; the old 1v2 win is not 1v3's");
  assert.deepEqual([...windowBadges({ window: regular, cards: [[1, 3]], lineups, today: "2026-12-08", teamCount: 8, recorded: { frozen: true, results: [], scores: [] } }).winners], []);
});
