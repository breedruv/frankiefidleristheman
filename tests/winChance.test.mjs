import test from "node:test";
import assert from "node:assert/strict";
import { normalCdf, percentLabel, sideEstimate, slotEstimate, winChance } from "../lib/winChance.mjs";

const row = (slot, extra = {}) => ({ slot, player_id: 1, opponent_abbr: "X", status: "12/29 - 10:00 PM EST", points: null, ...extra });
const proj = (pts, low = pts - 7, high = pts + 7) => ({ pts, low, high });

test("normalCdf matches known values", () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normalCdf(1.2816) - 0.9) < 1e-3);
  assert.ok(Math.abs(normalCdf(-1.96) - 0.025) < 1e-3);
});

test("finished game is actual points with no spread", () => {
  assert.deepEqual(slotEstimate(row("C", { status: "Final", points: 15 }), proj(10)), { mean: 15, sd: 0, known: true });
});

test("upcoming game uses projection and a spread from the 10th/90th percentiles", () => {
  const e = slotEstimate(row("C"), proj(14, 7, 21));
  assert.equal(e.mean, 14);
  assert.ok(Math.abs(e.sd - 14 / 2.5632) < 1e-3);
});

test("upcoming game with no projection is flagged unknown", () => {
  assert.equal(slotEstimate(row("C"), undefined).known, false);
});

test("live game keeps at least the points already scored", () => {
  const e = slotEstimate(row("C", { status: "5:00 - 2nd", points: 20 }), proj(14));
  assert.equal(e.mean, 20);
});

test("no player or no game scores nothing", () => {
  assert.deepEqual(slotEstimate({ slot: "C" }, undefined), { mean: 0, sd: 0, known: true });
});

test("side totals only the five starters, never T1 or T2", () => {
  const rows = ["C", "F1", "F2", "G1", "G2", "T1", "T2"].map((slot) => row(slot));
  const side = sideEstimate(rows, () => proj(10));
  assert.equal(side.mean, 50);
});

test("equal teams are 50-50; a better team is favored; settled results are 0, 1 or half", () => {
  assert.ok(Math.abs(winChance({ mean: 60, sd: 10 }, { mean: 60, sd: 10 }) - 0.5) < 1e-9);
  assert.ok(winChance({ mean: 70, sd: 10 }, { mean: 60, sd: 10 }) > 0.5);
  assert.equal(winChance({ mean: 70, sd: 0 }, { mean: 60, sd: 0 }), 1);
  assert.equal(winChance({ mean: 60, sd: 0 }, { mean: 60, sd: 0 }), 0.5);
});

test("percent labels never claim certainty while games remain", () => {
  assert.equal(percentLabel(0.999), "99%");
  assert.equal(percentLabel(0.001), "1%");
  assert.equal(percentLabel(1, true), "100%");
});
