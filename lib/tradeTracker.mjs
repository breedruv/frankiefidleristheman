// Trade tracker rankings, matching "AS Fantasy Trade Tracker.xlsx" (tasks/trade-tracker.md).

const round1 = (value) => Math.round(value * 10) / 10;
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** games: [{ game_id, game_date, pts, minutes }] in any order. */
export function playerStats(games, includeZeroMinutes = true) {
  const played = includeZeroMinutes ? games : games.filter((game) => Number(game.minutes) > 0);
  const points = [...played]
    .sort((a, b) => String(b.game_date).localeCompare(String(a.game_date)) || Number(b.game_id) - Number(a.game_id))
    .map((game) => Number(game.pts) || 0);
  const count = points.length;
  const zeroGames = games.filter((game) => !(Number(game.minutes) > 0)).length;
  if (!count) return { games: 0, zeroGames, recent: [], last3: null, ppg: null, max: null, min: null, adj: null };

  const max = Math.max(...points);
  const min = Math.min(...points);
  const total = points.reduce((sum, value) => sum + value, 0);
  const recent = points.slice(0, 3);
  return {
    games: count,
    zeroGames,
    recent,
    last3: round1(mean(recent)),
    ppg: round1(total / count),
    max,
    min,
    // One best and one worst game dropped; too few games to drop any falls back to PPG.
    adj: round1(count >= 3 ? (total - max - min) / (count - 2) : total / count)
  };
}

/** Excel RANK: ties share a rank and the next one is skipped. Null values are unranked. */
export function rankValues(values, direction = 'desc') {
  return values.map((value) => value == null ? null
    : 1 + values.filter((other) => other != null && (direction === 'desc' ? other > value : other < value)).length);
}

/**
 * Ranks every player against the others in `players` (all of them, or one position).
 * players: [{ player_id, pickNumber, games }]. Returns rows ordered best first, unranked last.
 */
export function rankPlayers(players, includeZeroMinutes = true) {
  const rows = players.map((player) => ({ ...player, ...playerStats(player.games, includeZeroMinutes) }));
  const byLast3 = rankValues(rows.map((row) => row.last3));
  const byPpg = rankValues(rows.map((row) => row.ppg));
  const byAdj = rankValues(rows.map((row) => row.adj));
  // Draft slot among this group: the order drafted within a position, or overall.
  const pickOrder = rankValues(rows.map((row) => row.pickNumber ?? null), 'asc');
  rows.forEach((row, index) => {
    row.rankLast3 = byLast3[index];
    row.rankPpg = byPpg[index];
    row.rankAdj = byAdj[index];
    row.avgRank = row.games ? (row.rankLast3 + row.rankPpg + row.rankAdj) / 3 : null;
    row.value = row.avgRank == null || pickOrder[index] == null ? null : round1(pickOrder[index] - row.avgRank);
  });
  const standing = rankValues(rows.map((row) => row.avgRank), 'asc');
  rows.forEach((row, index) => { row.standing = standing[index]; });
  return rows.sort((a, b) => (a.standing ?? Infinity) - (b.standing ?? Infinity) || a.pickNumber - b.pickNumber);
}
