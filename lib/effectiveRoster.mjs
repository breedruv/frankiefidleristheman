// Who owns each drafted player for a scoring window: draft selections, with
// trades (fantasy_roster_moves) layered on top, mirroring python/import_lineups.py.
export const teamKey = (code) => String(code ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * picks: [{ player_id, team_code }]; moves: [{ id, player_id, to_team_id, move_date }]
 * teams: [{ fantasy_team_id, short_code }]. Returns Map(player_id -> fantasy_team_id).
 * Moves for players who were never drafted are ignored (the pool is fixed).
 */
export function effectiveOwners(picks, moves, teams, windowEnd) {
  const idByKey = new Map(teams.map((team) => [teamKey(team.short_code), team.fantasy_team_id]));
  const owner = new Map();
  const drafted = new Set(picks.map((pick) => pick.player_id)); // the pool never grows or shrinks
  for (const pick of picks) {
    const id = idByKey.get(teamKey(pick.team_code));
    if (id) owner.set(pick.player_id, id);
  }
  const ordered = [...moves].sort((a, b) => {
    if (a.move_date !== b.move_date) {
      if (!a.move_date) return 1;
      if (!b.move_date) return -1;
      return a.move_date < b.move_date ? -1 : 1;
    }
    return a.id - b.id;
  });
  for (const move of ordered) {
    if (!drafted.has(move.player_id)) continue; // off-pool move: ignored, never admits a free agent
    if (move.move_date && move.move_date > windowEnd) continue;
    if (move.to_team_id) owner.set(move.player_id, move.to_team_id);
    else owner.delete(move.player_id);
  }
  return owner;
}

export function rosterFor(owners, teamId) {
  return [...owners].filter(([, id]) => id === teamId).map(([playerId]) => playerId);
}

/** Moves that name a player who was never drafted. They are ignored when building rosters; report them. */
export function offPoolMoves(picks, moves) {
  const drafted = new Set(picks.map((pick) => pick.player_id));
  return moves.filter((move) => !drafted.has(move.player_id));
}

/**
 * The draft picks a team owns as of windowEnd: trades layered over selections.
 * Falls back to the original draft owner when the team list is empty or the code is unknown,
 * so a page still shows the drafted roster if the team table cannot be read.
 */
export function picksForTeam(picks, moves, teams, teamCode, windowEnd) {
  const wanted = teamKey(teamCode);
  const team = teams.find((row) => teamKey(row.short_code) === wanted);
  if (!team) return picks.filter((pick) => teamKey(pick.team_code) === wanted);
  const owners = effectiveOwners(picks, moves, teams, windowEnd);
  return picks.filter((pick) => owners.get(pick.player_id) === team.fantasy_team_id);
}
