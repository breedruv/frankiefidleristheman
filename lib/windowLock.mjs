import { SLOTS, scheduledGames } from './lineupRules.mjs';

const NOT_PLAYING = /postpone|cancel|suspend/i;

/** Tip time (ms) of the game a lineup slot will use, or null when unknown. */
function slotTip(lineup, def, games, collegeTeamId) {
  const gameId = lineup[`${def.column}_game_id`];
  const game = gameId
    ? games.find((g) => g.game_id === gameId)
    : scheduledGames(games.filter((g) => !NOT_PLAYING.test(g.status || '')), collegeTeamId)[0];
  if (!game || NOT_PLAYING.test(game.status || '') || !game.game_datetime) return null;
  const tip = Date.parse(game.game_datetime);
  return Number.isFinite(tip) ? tip : null;
}

/**
 * First tip-off among every player in the window's saved lineups, as an ISO time,
 * or null if nothing has a known tip time. Games with no tip time are ignored.
 */
export function firstTipOff(lineups, collegeTeamByPlayer, games) {
  let first = null;
  for (const lineup of lineups) {
    for (const def of SLOTS) {
      const playerId = lineup[`${def.column}_id`];
      if (!playerId) continue;
      const tip = slotTip(lineup, def, games, collegeTeamByPlayer.get(playerId));
      if (tip !== null && (first === null || tip < first)) first = tip;
    }
  }
  return first === null ? null : new Date(first).toISOString();
}

/** A window is locked when a lock row exists or its cutoff has passed. */
export function lockState(lockRow, cutoffIso, nowMs = Date.now()) {
  if (lockRow) return { locked: true, reason: lockRow.reason || 'manual' };
  if (cutoffIso && nowMs >= Date.parse(cutoffIso)) return { locked: true, reason: 'tip-off' };
  return { locked: false, reason: null };
}
