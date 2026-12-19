// Windows that start today (Eastern) and Andrew and Sam's saved team lineup for each.
import { supabase } from "./supabase.js";
import { normalizeTeam } from "./draftRules.mjs";
import { easternDate } from "./liveScoring.mjs";

const must = ({ data, error }, label) => {
  if (error) throw new Error(`${label}: ${error.message}`);
  return data || [];
};

export async function windowsStartingToday(now = new Date()) {
  const today = easternDate(now.toISOString());
  return must(await supabase.from("fantasy_weeks").select("season,season_type,week,label,start_date").eq("start_date", today), "fantasy_weeks");
}

// Our team's lineup for a window, and whether we are playing in it (null when no matchups are set yet).
export async function ourWindow(window) {
  const code = process.env.OUR_TEAM_CODE || "AS";
  const team = must(await supabase.from("fantasy_teams").select("fantasy_team_id,short_code"), "fantasy_teams")
    .find((row) => normalizeTeam(row.short_code) === code);
  if (!team) throw new Error(`fantasy team ${code} not found`);
  const key = (query) => query.eq("season", window.season).eq("season_type", window.season_type).eq("week", window.week);
  const matchups = must(await key(supabase.from("fantasy_matchups").select("fantasy_team_id")), "fantasy_matchups");
  const lineups = must(await key(supabase.from("fantasy_lineups").select("*")).eq("fantasy_team_id", team.fantasy_team_id), "fantasy_lineups");
  return {
    lineup: lineups[0] || null,
    playing: matchups.length ? matchups.some((row) => row.fantasy_team_id === team.fantasy_team_id) : null
  };
}
