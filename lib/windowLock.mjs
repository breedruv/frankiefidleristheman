import { SLOTS } from './lineupRules.mjs';

// Same rule as commissioner_window_cutoff in db/commissioner-lineups.sql (the database decides
// locks; this only explains the cutoff on screen). Games that were postponed or cancelled never
// tipped; games with no tip time are unknown. A suspended game still counts: it did start.
const NOT_PLAYED = /postpone|cancel/i;

const tipOf = (game) => {
  if (!game || NOT_PLAYED.test(game.status || '') || !game.game_datetime) return null;
  const tip = Date.parse(game.game_datetime);
  return Number.isFinite(tip) ? tip : null;
};

/** Tip times (ms) a slot can start on: its chosen game, or any known game of the player's college. */
function slotTips(lineup, def, games, collegeTeamId) {
  const gameId = lineup[`${def.column}_game_id`];
  // Either way the game must involve the player's college; a pick for someone else's game is stale, not a trigger.
  const own = games.filter((g) => collegeTeamId && (g.home_team_id === collegeTeamId || g.away_team_id === collegeTeamId));
  const candidates = gameId ? own.filter((g) => g.game_id === gameId) : own;
  return candidates.map(tipOf).filter((tip) => tip !== null);
}

/** Earliest known tip-off among every player in saved lineups (ISO), or null. */
export function firstTipOff(lineups, collegeTeamByPlayer, games) {
  const tips = [];
  for (const lineup of lineups) {
    for (const def of SLOTS) {
      const playerId = lineup[`${def.column}_id`];
      if (playerId) tips.push(...slotTips(lineup, def, games, collegeTeamByPlayer.get(playerId)));
    }
  }
  return tips.length ? new Date(Math.min(...tips)).toISOString() : null;
}

/** A window is locked when a lock row exists or its cutoff has passed. */
export function lockState(lockRow, cutoffIso, nowMs = Date.now()) {
  if (lockRow) return { locked: true, reason: lockRow.reason || 'manual' };
  if (cutoffIso && nowMs >= Date.parse(cutoffIso)) return { locked: true, reason: 'tip-off' };
  return { locked: false, reason: null };
}
