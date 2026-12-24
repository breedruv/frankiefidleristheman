import test from "node:test";
import assert from "node:assert/strict";
import { latestProjections, projectionLabel, projectionRows, projectionTitle } from "../lib/projections.mjs";

test("the latest run wins for each player and game, whatever order the rows arrive in", () => {
  const rows = [
    { player_id: 1, game_id: 10, projected_pts: "14.0", model_version: "v1", run_at: "2026-12-19T08:00:00Z" },
    { player_id: 1, game_id: 10, projected_pts: "16.5", low_pts: "6.0", high_pts: "25.4", chance_plays: "0.980", model_version: "v2", run_at: "2026-12-19T12:00:00Z" },
    { player_id: 1, game_id: 10, projected_pts: "15.0", model_version: "v2", run_at: "2026-12-19T10:00:00Z" },
    { player_id: 1, game_id: 11, projected_pts: "9.0", model_version: "v2", run_at: "2026-12-19T12:00:00Z" }
  ];
  const latest = latestProjections(rows);
  assert.deepEqual(latest.get("1:10"), { pts: 16.5, low: 6, high: 25.4, chance: 0.98, modelVersion: "v2", runAt: "2026-12-19T12:00:00Z" });
  assert.equal(latest.get("1:11").pts, 9);
  assert.equal(latest.get("1:11").low, null);
  assert.equal(latest.size, 2);
});

test("bad timestamps are ignored and labels are empty without a projection", () => {
  assert.equal(latestProjections([{ player_id: 1, game_id: 1, projected_pts: 5, model_version: "v", run_at: "nope" }]).size, 0);
  assert.equal(projectionLabel(undefined), "");
  assert.equal(projectionTitle(undefined), "");
});

test("labels show the expected points only, never the range", () => {
  assert.equal(projectionLabel({ pts: 14.44, low: 4, high: 21.6 }), "Proj 14.4 pts");
  assert.equal(projectionLabel({ pts: 12, low: null, high: null }), "Proj 12.0 pts");
  assert.match(projectionTitle({ pts: 12, chance: 0.98 }), /98% chance he plays/);
});

const csvRow = (overrides = {}) => ({
  "Fantasy Team": "AS", Player: "Alex Condon", "Player ID": "5174657", "Game ID": "401911353", Date: "2026-12-18",
  "Projected PTS": "14.4", "Low (10%)": "4.0", "High (90%)": "21.6", "Chance Plays": "99%", "If He Plays": "14.8",
  ...overrides
});
const options = { season: 2026, modelVersion: "v4", runAt: "2026-12-19T08:00:00.000Z" };

test("projectionRows maps the model's games CSV to database rows", () => {
  const { rows, skipped } = projectionRows([csvRow()], options);
  assert.deepEqual(skipped, []);
  assert.deepEqual(rows, [{
    player_id: 5174657, game_id: 401911353, game_date: "2026-12-18", season: 2026, projected_pts: 14.4,
    low_pts: 4, high_pts: 21.6, chance_plays: 0.99, if_plays_pts: 14.8, model_version: "v4", run_at: "2026-12-19T08:00:00.000Z"
  }]);
});

test("projectionRows reads a chance written as a fraction too", () => {
  assert.equal(projectionRows([csvRow({ "Chance Plays": "0.85" })], options).rows[0].chance_plays, 0.85);
});

test("projectionRows keeps only games inside from/to and skips unreadable rows", () => {
  const { rows, skipped } = projectionRows([
    csvRow({ Date: "2026-12-17", "Game ID": "1" }),
    csvRow({ Date: "2026-12-19", "Game ID": "2" }),
    csvRow({ Date: "2026-12-22", "Game ID": "3" }),
    csvRow({ Player: "No Id", "Player ID": "" }),
    csvRow({ Player: "No Projection", "Projected PTS": "" }),
    csvRow({ Player: "Out Of Range", "Projected PTS": "140" })
  ], { ...options, fromDate: "2026-12-18", toDate: "2026-12-20" });
  assert.deepEqual(rows.map((row) => row.game_id), [2]);
  assert.deepEqual(skipped, ["No Id", "No Projection", "Out Of Range"]);
});

test("projectionRows keeps one row per player and game", () => {
  const { rows } = projectionRows([csvRow({ "Projected PTS": "10" }), csvRow({ "Projected PTS": "12" })], options);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].projected_pts, 12);
});
