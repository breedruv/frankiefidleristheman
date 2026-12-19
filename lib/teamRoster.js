import { supabase, hasSupabase } from './supabase';
import { picksForTeam } from './effectiveRoster.mjs';

const FANTASY_SEASON = 2026;

/** Today's date in Eastern time (YYYY-MM-DD). */
export function easternToday(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

/**
 * Draft picks a team currently owns, with trades applied (fantasy_roster_moves over draft_selections).
 * `teams` is the fantasy_teams list the caller already has. A failed moves read falls back to the draft owner.
 */
export async function currentTeamPicks({ picks, teams, teamCode, asOf = easternToday() }) {
  let moves = [];
  if (hasSupabase && supabase) {
    const { data, error } = await supabase
      .from('fantasy_roster_moves')
      .select('id,player_id,to_team_id,move_date')
      .eq('season', FANTASY_SEASON)
      .limit(5000);
    if (error) console.warn('Roster moves unavailable, using draft owners', error.message);
    else moves = data ?? [];
  }
  return picksForTeam(picks, moves, teams ?? [], teamCode, asOf);
}
