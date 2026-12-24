import { supabase, hasSupabase } from './supabase';
import { commissionerAccess } from './commissionerAuth';
import { bracketGames, partsByTeam } from './bracket.mjs';
import { decideFromParts, effectiveResult } from './matchupResults.mjs';

const SEASON = 2026;
const easternToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

/**
 * Christmas Tournament bracket for the commissioner: saved pairings, results and the suggested next games.
 * Read-only. A recorded (frozen or overridden) result wins; otherwise a window that has ended is scored from the
 * live lineup scores and marked provisional, and a window still in play is waiting. Nothing is written.
 */
export async function loadBracket() {
  if (!(await commissionerAccess())) throw new Error('Not allowed.');
  if (!hasSupabase) return null;
  const read = async (table, columns) => {
    const { data, error } = await supabase.from(table).select(columns).eq('season', SEASON).eq('season_type', 'christmas').limit(5000);
    if (error) throw new Error(`${table}: ${error.message}`);
    return data || [];
  };
  const [weeks, rows, recorded] = await Promise.all([
    read('fantasy_weeks', 'week,start_date,end_date'),
    read('fantasy_matchups', 'week,fantasy_team_id,opponent_fantasy_team_id'),
    read('fantasy_matchup_results', 'week,team_a,team_b,status,winner,decided_by,override_winner')
  ]);
  const today = easternToday();
  const endOf = new Map(weeks.map((w) => [w.week, w.end_date]));
  const savedPairs = {};
  for (const r of rows) {
    if (r.fantasy_team_id < r.opponent_fantasy_team_id) (savedPairs[r.week] ||= []).push([r.fantasy_team_id, r.opponent_fantasy_team_id]);
  }
  const results = [];
  const provisional = new Set();
  for (const week of Object.keys(savedPairs).map(Number)) {
    const have = recorded.filter((r) => r.week === week);
    let scores = null;
    for (const [a, b] of savedPairs[week]) {
      const row = have.find((r) => r.team_a === a && r.team_b === b);
      if (row) {
        const eff = effectiveResult(row);
        results.push({ round: week, a, b, state: eff.status === 'decided' ? 'final' : eff.status, winner: eff.winner });
        continue;
      }
      if (!endOf.get(week) || endOf.get(week) >= today) { results.push({ round: week, a, b, state: 'waiting' }); continue; }
      if (!scores) {
        // The recorder's own slot states (final with a box score, review for a missing box score or lineup, waiting), so a
        // provisional result never treats missing data as a completed zero.
        const { data, error } = await supabase.rpc('fantasy_slot_states', { p_season: SEASON, p_season_type: 'christmas', p_week: week, p_as_of: new Date().toISOString() });
        if (error) throw new Error(`fantasy_slot_states: ${error.message}`);
        scores = partsByTeam(data || []);
      }
      const home = scores.get(a);
      const away = scores.get(b);
      if (!home || !away) { results.push({ round: week, a, b, state: 'review' }); continue; }
      const decision = decideFromParts({ team: a, ...home }, { team: b, ...away });
      results.push({ round: week, a, b, state: decision.status === 'decided' ? 'final' : decision.status, winner: decision.winner });
      provisional.add(week);
    }
  }
  return { games: bracketGames({ savedPairs, results }), provisionalRounds: [...provisional] };
}
