import { supabase, hasSupabase } from './supabase';
import { currentMember } from './auth';
import { effectiveOwners, teamKey } from './effectiveRoster.mjs';
import { easternGameDay } from './liveScoring.mjs';
import { DRAFT_SEASON } from './draftRules.mjs';

// ESPN labels a season by the year it ends.
const ESPN_SEASON = DRAFT_SEASON + 1;

async function paged(table, columns, build = (query) => query) {
  const rows = [];
  for (;;) {
    const { data, error } = await build(supabase.from(table).select(columns)).range(rows.length, rows.length + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

/** Every drafted player with their current fantasy team and this season's box scores. Members only. */
export async function loadTradeTracker() {
  if (!(await currentMember())) throw new Error('Not allowed.');
  if (!hasSupabase) throw new Error('Player storage is not configured.');

  const [picks, moves, teams, colleges, exhibitions] = await Promise.all([
    paged('draft_selections', 'player_id,player_name,team_code,drafted_position,pick_number', (q) => q.eq('season', DRAFT_SEASON).order('pick_number')),
    paged('fantasy_roster_moves', 'id,player_id,to_team_id,move_date', (q) => q.eq('season', DRAFT_SEASON).order('id')),
    paged('fantasy_teams', 'fantasy_team_id,short_code', (q) => q.order('fantasy_team_id')),
    paged('teams', 'team_id,abbreviation', (q) => q.order('team_id')),
    paged('games', 'game_id', (q) => q.eq('is_exhibition', true).order('game_id'))
  ]);
  const ids = picks.map((pick) => pick.player_id);
  if (!ids.length) return [];
  const [profiles, boxScores] = await Promise.all([
    paged('players', 'player_id,first_name,last_name,team_id', (q) => q.in('player_id', ids).order('player_id')),
    paged('player_games', 'game_id,player_id,game_date,pts,minutes', (q) => q.eq('season', ESPN_SEASON).in('player_id', ids).order('game_id').order('player_id'))
  ]);

  const owners = effectiveOwners(picks, moves, teams, easternGameDay().iso);
  const teamCodes = new Map(teams.map((team) => [team.fantasy_team_id, team.short_code]));
  const collegeNames = new Map(colleges.map((team) => [team.team_id, team.abbreviation]));
  const profileById = new Map(profiles.map((player) => [player.player_id, player]));
  const skipped = new Set(exhibitions.map((game) => Number(game.game_id)));
  const gamesByPlayer = new Map(ids.map((id) => [id, []]));
  for (const { player_id, ...game } of boxScores) {
    if (!skipped.has(Number(game.game_id))) gamesByPlayer.get(player_id)?.push(game);
  }

  return picks.map((pick) => {
    const player = profileById.get(pick.player_id);
    const team = teamCodes.get(owners.get(pick.player_id)) || '';
    return {
      player_id: pick.player_id,
      name: `${player?.first_name || ''} ${player?.last_name || ''}`.trim() || pick.player_name || `Player ${pick.player_id}`,
      position: pick.drafted_position,
      pickNumber: pick.pick_number,
      college: collegeNames.get(player?.team_id) || '',
      team,
      isUs: teamKey(team) === 'as',
      games: gamesByPlayer.get(pick.player_id)
    };
  });
}
