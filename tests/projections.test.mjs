import test from "node:test";
import assert from "node:assert/strict";
import { latestProjections, projectionLabel } from "../lib/projections.mjs";

test("the latest run wins for each player and game, whatever order the rows arrive in", () => {
  const rows = [
    { player_id: 1, game_id: 10, projected_pts: "14.0", model_version: "v1", run_at: "2026-12-19T08:00:00Z" },
    { player_id: 1, game_id: 10, projected_pts: "16.5", model_version: "v2", run_at: "2026-12-19T12:00:00Z" },
    { player_id: 1, game_id: 10, projected_pts: "15.0", model_version: "v2", run_at: "2026-12-19T10:00:00Z" },
    { player_id: 1, game_id: 11, projected_pts: "9.0", model_version: "v2", run_at: "2026-12-19T12:00:00Z" }
  ];
  const latest = latestProjections(rows);
  assert.equal(latest.get("1:10").pts, 16.5);
  assert.equal(latest.get("1:10").modelVersion, "v2");
  assert.equal(latest.get("1:11").pts, 9);
  assert.equal(latest.size, 2);
});

test("bad timestamps are ignored and labels are empty without a projection", () => {
  assert.equal(latestProjections([{ player_id: 1, game_id: 1, projected_pts: 5, model_version: "v", run_at: "nope" }]).size, 0);
  assert.equal(projectionLabel(undefined), "");
  assert.equal(projectionLabel({ pts: 12 }), "Proj 12.0 pts");
});
