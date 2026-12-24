// Projected starting-five totals and win chance for a scoreboard matchup (Andrew and Sam only; advisory, never scored).
// Each starter's points are treated as an independent normal: mean = projection, spread from the model's 10th/90th
// percentiles. A finished game is its actual points with no spread; a live game keeps at least the points scored.

import { gameState } from "./scoreboardFocus.mjs";

const STARTERS = ["C", "F1", "F2", "G1", "G2"];
const Z90 = 1.2816; // the 10th and 90th percentiles of a normal sit 1.2816 standard deviations from the mean
const DEFAULT_SD = 5.5; // when the model gave no range: about the season-average error of a points projection
const LIVE_SPREAD = 0.5; // a started game has less left to be uncertain about

// Standard normal cumulative distribution (Abramowitz and Stegun 7.1.26).
export function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI)) * poly;
  return z >= 0 ? 1 - tail : tail;
}

/** One starter's expected points and spread: { mean, sd, known }. `projection` is { pts, low, high } or undefined. */
export function slotEstimate(row, projection) {
  if (!row?.player_id || !row.opponent_abbr) return { mean: 0, sd: 0, known: true }; // no player or no game: scores nothing
  const state = gameState(row.status);
  const scored = Number(row.points);
  const hasPoints = row.points !== null && row.points !== undefined && Number.isFinite(scored);
  if (state === "final" || state === "off") return { mean: hasPoints ? scored : 0, sd: 0, known: true };
  if (!projection || !Number.isFinite(projection.pts)) return { mean: hasPoints ? scored : 0, sd: DEFAULT_SD, known: false };
  const range = Number.isFinite(projection.low) && Number.isFinite(projection.high) && projection.high > projection.low
    ? (projection.high - projection.low) / (2 * Z90)
    : DEFAULT_SD;
  if (state === "live") return { mean: Math.max(scored || 0, projection.pts), sd: range * LIVE_SPREAD, known: true };
  return { mean: projection.pts, sd: range, known: true };
}

/** Totals for one side: { mean, sd, known } over its five starters. `projectionFor(row)` returns a projection or undefined. */
export function sideEstimate(rows = [], projectionFor = () => undefined) {
  const bySlot = new Map(rows.map((row) => [row.slot, row]));
  let mean = 0;
  let variance = 0;
  let known = true;
  for (const slot of STARTERS) {
    const row = bySlot.get(slot);
    const estimate = slotEstimate(row, row ? projectionFor(row) : undefined);
    mean += estimate.mean;
    variance += estimate.sd ** 2;
    if (!estimate.known) known = false;
  }
  return { mean, sd: Math.sqrt(variance), known };
}

/** Chance (0 to 1) that side A finishes ahead of side B. Both finished: 1, 0 or 0.5 on a tie. */
export function winChance(a, b) {
  const spread = Math.sqrt(a.sd ** 2 + b.sd ** 2);
  if (spread === 0) return a.mean > b.mean ? 1 : a.mean < b.mean ? 0 : 0.5;
  return normalCdf((a.mean - b.mean) / spread);
}

/** "62%" for display, never "0%" or "100%" while a game is still to be played. */
export function percentLabel(chance, settled = false) {
  if (!Number.isFinite(chance)) return "";
  const rounded = Math.round(chance * 100);
  if (settled) return `${rounded}%`;
  return `${Math.min(99, Math.max(1, rounded))}%`;
}
