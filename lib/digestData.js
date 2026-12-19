// Collects what the daily digest reports: Andrew and Sam's roster games today, their injuries, collector heartbeat.
import { supabase } from "./supabase.js";
import { ourRoster } from "./injuryCheck.js";
import { easternGameDay } from "./liveScoring.mjs";

const must = ({ data, error }, label) => {
  if (error) throw new Error(`${label}: ${error.message}`);
  return data || [];
};

export async function loadDigestData(now = new Date()) {
  const roster = await ourRoster(now);
  const day = easternGameDay(now);
  const teamIds = [...new Set(roster.players.map((p) => p.team_id).filter(Boolean))];
  const games = [];
  if (teamIds.length) {
    const list = teamIds.join(",");
    const rows = must(await supabase.from("games").select("game_id,game_datetime,status,home_team_id,home_team_name,away_team_id,away_team_name")
      .eq("is_exhibition", false).gte("game_datetime", day.start).lt("game_datetime", day.end)
      .or(`home_team_id.in.(${list}),away_team_id.in.(${list})`), "games");
    for (const row of rows) {
      if (/postpone|cancel/i.test(row.status || "")) continue;
      for (const player of roster.players) {
        const home = player.team_id === row.home_team_id;
        if (!home && player.team_id !== row.away_team_id) continue;
        games.push({ player: player.name, starter: roster.starters.has(player.player_id), away: !home,
          opponent: (home ? row.away_team_name : row.home_team_name) || "TBD", tip: row.game_datetime });
      }
    }
  }
  const ids = roster.players.map((p) => p.player_id);
  const names = new Map(roster.players.map((p) => [p.player_id, p.name]));
  const injuries = ids.length
    ? must(await supabase.from("player_injuries").select("player_id,status,injury").in("player_id", ids).is("cleared_at", null), "player_injuries")
        .map((row) => ({ player: names.get(Number(row.player_id)) || String(row.player_id), status: row.status, injury: row.injury, starter: roster.starters.has(Number(row.player_id)) }))
    : [];
  const beat = must(await supabase.from("sync_log").select("last_run_at").eq("run_type", "collector_heartbeat"), "sync_log")[0];
  const heartbeatAgeMinutes = beat?.last_run_at ? (now.getTime() - Date.parse(beat.last_run_at)) / 60000 : null;
  return { games, injuries, heartbeatAgeMinutes };
}
