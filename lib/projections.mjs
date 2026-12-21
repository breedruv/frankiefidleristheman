// Projections shown on /matchup (tasks/projections-matchup.md). Advisory only; never used for scoring.
// The ML model on the 24/7 PC writes weekly_<start>_games.csv; scripts/import-projections.js turns it into
// player_projections rows with projectionRows(), and the page shows the latest run per player and game.

const number = (value) => {
  const text = String(value ?? "").trim().replace(/%$/, "");
  if (text === "") return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
};

const id = (value) => {
  const num = number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
};

/**
 * Rows from the model's games CSV (objects keyed by header) to database rows.
 * Keeps games on or after `fromDate` and on or before `toDate` (YYYY-MM-DD, either may be null); games before
 * `fromDate` already tipped and keep the projection uploaded before they did.
 */
export function projectionRows(csvRows, { season, modelVersion, runAt, fromDate = null, toDate = null }) {
  const rows = [];
  const skipped = [];
  for (const raw of csvRows) {
    const playerId = id(raw["Player ID"]);
    const gameId = id(raw["Game ID"]);
    const gameDate = String(raw.Date ?? "").trim();
    const projected = number(raw["Projected PTS"]);
    if (!playerId || !gameId || !/^\d{4}-\d{2}-\d{2}$/.test(gameDate) || projected === null || projected < 0 || projected > 100) {
      skipped.push(raw.Player || raw["Player ID"] || "(blank row)");
      continue;
    }
    if (fromDate && gameDate < fromDate) continue;
    if (toDate && gameDate > toDate) continue;
    const chanceText = String(raw["Chance Plays"] ?? "").trim();
    const chance = number(chanceText) === null ? null : number(chanceText) / (chanceText.endsWith("%") ? 100 : 1);
    rows.push({
      player_id: playerId,
      game_id: gameId,
      game_date: gameDate,
      season,
      projected_pts: projected,
      low_pts: number(raw["Low (10%)"]),
      high_pts: number(raw["High (90%)"]),
      chance_plays: chance === null ? null : Math.round(chance * 1000) / 1000,
      if_plays_pts: number(raw["If He Plays"]),
      model_version: modelVersion,
      run_at: runAt
    });
  }
  // One row per key: the database rejects an upsert batch that names the same key twice.
  const unique = new Map(rows.map((row) => [`${row.player_id}:${row.game_id}`, row]));
  return { rows: [...unique.values()], skipped };
}

const optional = (value) => (value === null || value === undefined || value === "" ? null : Number(value));

/** Latest run per player and game: Map keyed "playerId:gameId" to { pts, low, high, chance, modelVersion, runAt }. */
export function latestProjections(rows = []) {
  const latest = new Map();
  for (const row of rows) {
    const key = `${row.player_id}:${row.game_id}`;
    const runAt = Date.parse(row.run_at);
    const current = latest.get(key);
    if (!Number.isFinite(runAt) || (current && current.time >= runAt)) continue;
    latest.set(key, {
      pts: Number(row.projected_pts), low: optional(row.low_pts), high: optional(row.high_pts), chance: optional(row.chance_plays),
      modelVersion: row.model_version, runAt: row.run_at, time: runAt
    });
  }
  return new Map([...latest].map(([key, { time, ...value }]) => [key, value]));
}

/** "Proj 14.4 (4-22)" (expected points and the 10th-90th percentile range); "" without a projection. */
export const projectionLabel = (projection) => {
  if (!projection || !Number.isFinite(projection.pts)) return "";
  const range = Number.isFinite(projection.low) && Number.isFinite(projection.high)
    ? ` (${Math.round(projection.low)}-${Math.round(projection.high)})`
    : " pts";
  return `Proj ${projection.pts.toFixed(1)}${range}`;
};

/** Hover text: what the numbers mean and the chance he plays. */
export const projectionTitle = (projection) => {
  if (!projection) return "";
  const chance = Number.isFinite(projection.chance) ? `; ${Math.round(projection.chance * 100)}% chance he plays` : "";
  return `Model projection, 10th-90th percentile range${chance}. A guide only; never used for scoring.`;
};
