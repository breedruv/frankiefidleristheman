import { supabase, hasSupabase } from './supabase';
import { commissionerAccess } from './commissionerAuth';
import { effectiveOwners } from './effectiveRoster.mjs';
import { SLOTS, gamesInWindow, gmForGame, positionLetters } from './lineupRules.mjs';
import { firstTipOff, lockState } from './windowLock.mjs';

export const FANTASY_SEASON = 2026;
const SOURCE_SEASON = FANTASY_SEASON + 1; // ESPN's 2027 is the 2026-27 fantasy season
const PHASE_ORDER = { christmas: 0, regular: 1, playoffs: 2 };


async function paged(table, columns, build) {
  const rows = [];
  for (;;) {
    const { data, error } = await build(supabase.from(table).select(columns)).range(rows.length, rows.length + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

// Loaders check access themselves so they are safe to reuse without a guard in the caller.
async function requireAccess() {
  if (!(await commissionerAccess())) throw new Error('Not allowed.');
}

export async function listWeeks() {
  await requireAccess();
  if (!hasSupabase) return [];
  const { data, error } = await supabase.from('fantasy_weeks').select('season_type,week,label,start_date,end_date')
    .eq('season', FANTASY_SEASON);
  if (error) throw new Error(error.message);
  return (data || []).sort((a, b) => PHASE_ORDER[a.season_type] - PHASE_ORDER[b.season_type] || a.week - b.week);
}

const easternToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

/** Window containing today, else the next upcoming one, else the last. */
export function defaultWeek(weeks, today = easternToday()) {
  return weeks.find((w) => w.start_date <= today && today <= w.end_date)
    || weeks.find((w) => w.start_date > today) || weeks[weeks.length - 1] || null;
}

/** Everything the page needs for one scoring window. */
export async function loadWindow(seasonType, week) {
  await requireAccess();
  const weeks = await listWeeks();
  const window = weeks.find((w) => w.season_type === seasonType && w.week === week);
  if (!window) return null;
  const key = { season: FANTASY_SEASON, season_type: seasonType, week };
  // The database decides and records an automatic lock (first tip-off of a saved lineup player).
  const synced = await supabase.rpc('commissioner_sync_lock', { p_season: FANTASY_SEASON, p_season_type: seasonType, p_week: week });
  if (synced.error) throw new Error(`fantasy_window_locks: ${synced.error.message}`);
  const [teams, picks, moves, lineups, matchups, lockRows] = await Promise.all([
    paged('fantasy_teams', 'fantasy_team_id,name,short_code', (q) => q.order('fantasy_team_id')),
    paged('draft_selections', 'player_id,player_name,team_code,drafted_position', (q) => q.eq('season', FANTASY_SEASON).order('pick_number')),
    paged('fantasy_roster_moves', 'id,player_id,to_team_id,move_date', (q) => q.eq('season', FANTASY_SEASON)),
    paged('fantasy_lineups', '*', (q) => q.match(key).order('fantasy_team_id')),
    paged('fantasy_matchups', 'fantasy_team_id,opponent_fantasy_team_id', (q) => q.match(key)),
    paged('fantasy_window_locks', '*', (q) => q.match(key))
  ]);
  const owners = effectiveOwners(picks, moves, teams, window.end_date);
  const ids = [...owners.keys()];
  const [players, listings, colleges] = await Promise.all([
    paged('players', 'player_id,team_id,first_name,last_name,position,height', (q) => q.in('player_id', ids)),
    paged('player_source_listings', 'player_id,position,height_in', (q) => q.eq('season', SOURCE_SEASON).in('player_id', ids)),
    paged('teams', 'team_id,abbreviation', (q) => q)
  ]);
  const abbr = new Map(colleges.map((t) => [t.team_id, t.abbreviation]));
  const profile = new Map(players.map((p) => [p.player_id, p]));
  const pickByPlayer = new Map(picks.map((p) => [p.player_id, p]));
  const playerInfo = new Map();
  for (const id of ids) {
    const p = profile.get(id) || {};
    const own = listings.filter((l) => l.player_id === id);
    const drafted = pickByPlayer.get(id);
    playerInfo.set(id, {
      playerId: id,
      name: drafted?.player_name || `${p.first_name || ''} ${p.last_name || ''}`.trim(),
      college: abbr.get(p.team_id) || '?',
      collegeTeamId: p.team_id ?? null,
      letters: positionLetters([drafted?.drafted_position, p.position, ...own.map((l) => l.position)],
        Math.max(p.height || 0, ...own.map((l) => l.height_in || 0)))
    });
  }
  // Games a day wider than the window, then kept by Eastern day (stored dates can be UTC days).
  const shift = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const games = gamesInWindow(await paged('games',
    'game_id,game_date,game_datetime,home_team_id,home_team_name,away_team_id,away_team_name,status',
    (q) => q.eq('is_exhibition', false).gte('game_date', shift(window.start_date, -1)).lte('game_date', shift(window.end_date, 1)).order('game_id')),
  window.start_date, window.end_date);

  const lineupByTeam = new Map(lineups.map((l) => [l.fantasy_team_id, l]));
  const cutoff = firstTipOff(lineups, new Map(ids.map((id) => [id, playerInfo.get(id).collegeTeamId])), games);
  const lock = lockState(lockRows[0] ?? null, null); // the database persists tip-off locks (sync above); cutoff is for display
  const teamViews = teams.map((team) => {
    const roster = ids.filter((id) => owners.get(id) === team.fantasy_team_id).map((id) => playerInfo.get(id))
      .sort((a, b) => a.name.localeCompare(b.name));
    const saved = lineupByTeam.get(team.fantasy_team_id);
    const slots = SLOTS.map((def) => {
      const playerId = saved?.[`${def.column}_id`] ?? null;
      const gm = playerId ? gmForGame(games, saved[`${def.column}_game_id`], playerInfo.get(playerId)?.collegeTeamId) : { number: null, stale: false };
      return { slot: def.slot, playerId, gm: gm.number, staleGame: gm.stale, savedGameId: saved?.[`${def.column}_game_id`] ?? null };
    });
    return { teamId: team.fantasy_team_id, code: team.short_code, name: team.name, roster, saved: Boolean(saved), version: saved?.created_at ?? null, slots };
  });
  const opponentOf = new Map(matchups.map((m) => [m.fantasy_team_id, m.opponent_fantasy_team_id]));
  return {
    window, weeks, teams: teamViews, games, cutoff, lock, locked: lock.locked,
    pairs: teamViews.map((t) => ({ teamId: t.teamId, opponentId: opponentOf.get(t.teamId) ?? null })),
    tipsKnown: games.some((g) => g.game_datetime)
  };
}
