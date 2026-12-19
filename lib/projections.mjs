// Projections shown on /matchup (tasks/projections-matchup.md). Advisory only; never used for scoring.

/** Latest run per player and game: Map keyed "playerId:gameId" to { pts, modelVersion, runAt }. */
export function latestProjections(rows = []) {
  const latest = new Map();
  for (const row of rows) {
    const key = `${row.player_id}:${row.game_id}`;
    const runAt = Date.parse(row.run_at);
    const current = latest.get(key);
    if (!Number.isFinite(runAt) || (current && current.time >= runAt)) continue;
    latest.set(key, { pts: Number(row.projected_pts), modelVersion: row.model_version, runAt: row.run_at, time: runAt });
  }
  return new Map([...latest].map(([key, { time, ...value }]) => [key, value]));
}

export const projectionLabel = (projection) => (projection && Number.isFinite(projection.pts) ? `Proj ${projection.pts.toFixed(1)} pts` : "");
