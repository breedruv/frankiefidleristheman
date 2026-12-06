// Lineup entry rules shared by the commissioner page: game numbers, eligibility
// and validation. Mirrors python/import_lineups.py (parse_gm, resolve_game).
export const SLOTS = [
  { slot: 'C', label: 'C', column: 'center', letter: 'C' },
  { slot: 'F1', label: 'F', column: 'forward1', letter: 'F' },
  { slot: 'F2', label: 'F', column: 'forward2', letter: 'F' },
  { slot: 'G1', label: 'G', column: 'guard1', letter: 'G' },
  { slot: 'G2', label: 'G', column: 'guard2', letter: 'G' },
  { slot: 'T1', label: 'T1', column: 't1', letter: null },
  { slot: 'T2', label: 'T2', column: 't2', letter: null }
];

export function parseGm(value) {
  const text = String(value ?? '').trim();
  if (!text) return { number: null };
  const found = /^(\d+)\s*(?:\([^)]*\))?$/.exec(text);
  if (!found || Number(found[1]) < 1) return { error: `"${text}" is not a game number` };
  return { number: Number(found[1]) };
}

const EASTERN = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The tip's Eastern calendar day; stored game_date can hold the UTC day. */
export function easternDay(game) {
  if (!game.game_datetime) return game.game_date;
  return EASTERN.format(new Date(game.game_datetime));
}

export function gamesInWindow(games, start, end) {
  return games
    .map((game) => ({ ...game, game_date: easternDay(game) }))
    .filter((game) => game.game_date >= start && game.game_date <= end);
}

export function scheduledGames(games, collegeTeamId) {
  const key = (g) => g.game_datetime || g.game_date || '';
  return games
    .filter((g) => collegeTeamId && (g.home_team_id === collegeTeamId || g.away_team_id === collegeTeamId))
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.game_id - b.game_id));
}

/** gm number -> { gameId } (null = first game played), or { error }. */
export function resolveGame(games, number, collegeTeamId) {
  if (number == null) return { gameId: null };
  const own = scheduledGames(games, collegeTeamId);
  if (number > own.length) return { error: `game ${number} asked for, ${own.length} scheduled in this window` };
  return { gameId: own[number - 1].game_id };
}

/** Stored game id -> gm number for display. stale = id no longer in this window's schedule. */
export function gmForGame(games, gameId, collegeTeamId) {
  if (gameId == null) return { number: null, stale: false };
  const index = scheduledGames(games, collegeTeamId).findIndex((g) => g.game_id === gameId);
  return index < 0 ? { number: null, stale: true } : { number: index + 1, stale: false };
}

const SUFFIX = /\s+(jr|sr|ii|iii|iv|v)\.?$/i;

/** The name the league sheet shows: last name only, without Jr/III. Multi-word and hyphenated names stay whole. */
export function sheetLastName(lastName, fullName = '') {
  const last = String(lastName ?? '').trim() || String(fullName ?? '').trim().split(/\s+/).slice(1).join(' ') || String(fullName ?? '').trim();
  const stripped = last.replace(SUFFIX, '').trim();
  return stripped || last;
}

/** The one position a player can start at: the position he was drafted at (C, F or G). */
export function draftedLetters(drafted) {
  const letter = String(drafted ?? '').trim().toUpperCase();
  return new Set(['C', 'F', 'G'].includes(letter) ? [letter] : []);
}

/**
 * entries: [{ slot, playerId, gm }]. players: Map(playerId -> { collegeTeamId, letters }).
 * rosterIds: Set of ids on the team's effective roster. games: window games.
 * Returns { errors, lineup } where lineup holds *_id and *_game_id columns.
 */
export function validateLineup(entries, { rosterIds, players, games }) {
  const errors = [];
  const lineup = {};
  const seen = new Set();
  for (const def of SLOTS) {
    const entry = entries.find((e) => e.slot === def.slot);
    const playerId = Number(entry?.playerId);
    if (!playerId) { errors.push(`${def.slot}: pick a player`); continue; }
    if (!rosterIds.has(playerId)) { errors.push(`${def.slot}: player is not on this team's roster`); continue; }
    if (seen.has(playerId)) { errors.push(`${def.slot}: player is already in the lineup`); continue; }
    seen.add(playerId);
    const info = players.get(playerId) || {};
    if (def.letter && !info.letters?.has(def.letter)) {
      errors.push(info.letters?.size
        ? `${def.slot}: player is not eligible at ${def.letter} (drafted at ${[...info.letters].join('/')})`
        : `${def.slot}: no drafted position on file for this player, so only T1/T2 is allowed`);
      continue;
    }
    const parsed = parseGm(entry.gm);
    if (parsed.error) { errors.push(`${def.slot}: ${parsed.error}`); continue; }
    const game = resolveGame(games, parsed.number, info.collegeTeamId);
    if (game.error) { errors.push(`${def.slot}: ${game.error}`); continue; }
    lineup[`${def.column}_id`] = playerId;
    lineup[`${def.column}_game_id`] = game.gameId;
  }
  return { errors, lineup };
}
