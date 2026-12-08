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
  // Windows, their confirmation snapshots, results and scores come from one database read (results_preview), so the
  // snapshot a member confirms always describes exactly the rows displayed.
  const preview = async () => {
    const { data, error } = await supabase.rpc('results_preview');
    if (error) throw new Error(`results_preview: ${error.message}`);
    return data || {};
  };
  const [{ windows: states = [], results = [], scores = [] }, weeks, teams, runs] = await Promise.all([
    preview(),
    read('fantasy_weeks', 'season,season_type,week,label,start_date,end_date'),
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
