import { supabase, hasSupabase } from './supabase';
import { currentMember } from './auth';

const PHASE_ORDER = { christmas: 0, regular: 1, playoffs: 2 };
const key = (r) => `${r.season}:${r.season_type}:${r.week}`;

/**
 * Member-only: every window the recorder has touched, newest first, with its matchups and team scores.
 * Read-only; recording happens only in record_matchup_results (pg_cron) and member actions.
 */
export async function loadResults() {
  if (!(await currentMember())) throw new Error('Not allowed.');
  if (!hasSupabase) return { windows: [], lastRun: null, teams: [] };
  const read = async (table, columns, build = (q) => q) => {
    const { data, error } = await build(supabase.from(table).select(columns));
    if (error) throw new Error(`${table}: ${error.message}`);
    return data || [];
  };
  // Windows (with their confirmation snapshot) are read before the results and scores they describe. A change in
  // between then makes the snapshot older than the rows shown, so a confirmation is refused as 'changed', never
  // accepted for rows the member did not see.
  const states = await read('fantasy_result_windows', '*');
  const [weeks, results, scores, teams, runs] = await Promise.all([
    read('fantasy_weeks', 'season,season_type,week,label,start_date,end_date'),
    read('fantasy_matchup_results', '*'),
    read('fantasy_team_window_scores', 'season,season_type,week,fantasy_team_id,starter_points,t1_points,t2_points,overall_win'),
    read('fantasy_teams', 'fantasy_team_id,short_code', (q) => q.order('fantasy_team_id')),
    read('fantasy_results_runs', '*', (q) => q.order('ran_at', { ascending: false }).limit(1))
  ]);
  const weekByKey = new Map(weeks.map((w) => [key(w), w]));
  const group = (rows) => rows.reduce((map, r) => map.set(key(r), [...(map.get(key(r)) || []), r]), new Map());
  const resultsByKey = group(results);
  const scoresByKey = group(scores);
  const windows = states.map((s) => ({
    ...s,
    week_info: weekByKey.get(key(s)) || null,
    results: (resultsByKey.get(key(s)) || []).sort((a, b) => a.team_a - b.team_a),
    scores: new Map((scoresByKey.get(key(s)) || []).map((r) => [r.fantasy_team_id, r]))
  })).sort((a, b) => (b.week_info?.end_date || '').localeCompare(a.week_info?.end_date || '')
    || PHASE_ORDER[a.season_type] - PHASE_ORDER[b.season_type]);
  return { windows, lastRun: runs[0] || null, teams };
}
