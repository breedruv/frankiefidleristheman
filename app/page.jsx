import { redirect } from "next/navigation";
import { currentMember } from "../lib/auth";
import { getDraftState } from "../lib/draftState";
import { currentTeamPicks } from "../lib/teamRoster";
import { getFantasyMatchups, getFantasyTeams, getFantasyWeekOptions, getPlayerHeadshots, getPlayerStatAverages, getPlayerSummaries } from "../lib/queries";
import { resolveDashboardMatchup } from "../lib/dashboardMatchup.mjs";
import { buildOpeningTournamentMatchups, buildRegularSeasonMatchups } from "../lib/regularSeasonSchedule.mjs";
import { seasonCalendar } from "../lib/seasonCalendar.mjs";
import { DEFAULT_TEAMS } from "../lib/draftRules.mjs";
import { buildSampleLineup } from "../lib/sampleMatchup.mjs";
import { supabase, hasSupabase } from "../lib/supabase";
import HomeDashboard from "./components/HomeDashboard";

export const dynamic = "force-dynamic";

const SLOTS = ["center", "forward1", "forward2", "guard1", "guard2", "t1", "t2"];

// Andrew's and Sam's saved proposals for the current scoring window, one "Player vs OPP" label per slot.
// A slot left on "Auto (first game)" shows the player's first game in the window.
async function getDashboardProposals(window) {
  const empty = () => Array(7).fill("No proposal yet");
  const result = { Andrew: empty(), Sam: empty() };
  if (!window || !hasSupabase || !supabase) return result;
  const { data: rows, error } = await supabase.from("fantasy_lineup_proposals").select("*")
    .eq("season", window.season ?? 2026).eq("season_type", window.season_type).eq("week", window.week);
  if (error || !rows?.length) return result;
  const playerIds = [...new Set(rows.flatMap((row) => SLOTS.map((slot) => row[`${slot}_id`])).filter(Boolean))];
  const { data: players = [] } = await supabase.from("players").select("player_id,first_name,last_name,team_id").in("player_id", playerIds);
  const playerById = new Map(players.map((player) => [Number(player.player_id), player]));
  const teamIds = [...new Set(players.map((player) => player.team_id).filter(Boolean))];
  const columns = "game_id,game_datetime,home_team_id,away_team_id";
  const [home, away] = teamIds.length ? await Promise.all([
    supabase.from("games").select(columns).gte("game_date", window.start_date).lte("game_date", window.end_date).in("home_team_id", teamIds),
    supabase.from("games").select(columns).gte("game_date", window.start_date).lte("game_date", window.end_date).in("away_team_id", teamIds)
  ]) : [{ data: [] }, { data: [] }];
  const games = [...(home.data || []), ...(away.data || [])].sort((a, b) => String(a.game_datetime).localeCompare(String(b.game_datetime)));
  const opponentIds = [...new Set(games.flatMap((game) => [game.home_team_id, game.away_team_id]).filter(Boolean))];
  const { data: teams = [] } = opponentIds.length ? await supabase.from("teams").select("team_id,abbreviation,short_display_name").in("team_id", opponentIds) : { data: [] };
  const teamLabel = new Map(teams.map((team) => [Number(team.team_id), team.abbreviation || team.short_display_name]));
  const label = (playerId, gameId) => {
    const player = playerById.get(Number(playerId));
    if (!player) return playerId ? `Player ${playerId}` : "—";
    const name = `${player.first_name} ${player.last_name}`;
    const teamGames = games.filter((game) => [Number(game.home_team_id), Number(game.away_team_id)].includes(Number(player.team_id)));
    const game = teamGames.find((row) => Number(row.game_id) === Number(gameId)) || teamGames[0];
    if (!game) return `${name} · no game`;
    const isHome = Number(game.home_team_id) === Number(player.team_id);
    const opponent = teamLabel.get(Number(isHome ? game.away_team_id : game.home_team_id)) || "TBD";
    return `${name} ${isHome ? "vs" : "@"} ${opponent}`;
  };
  for (const row of rows) {
    if (result[row.member_name]) result[row.member_name] = SLOTS.map((slot) => label(row[`${slot}_id`], row[`${slot}_game_id`]));
  }
  return result;
}

export default async function HomePage({ searchParams }) {
  const member = await currentMember();
  if (!member) redirect("/scoreboard");
  const resolvedSearchParams = await searchParams;
  const showSample = process.env.NODE_ENV !== "production" && resolvedSearchParams?.sample === "matchup";
  let draftState = { picks: [] };
  let teams = [];
  let matchup = { window: null, team: null, opponent: null };
  try {
    const [draft, fantasyTeams, christmasWeeks, regularWeeks, playoffWeeks] = await Promise.all([
      getDraftState(), getFantasyTeams(), getFantasyWeekOptions(2026, "christmas"),
      getFantasyWeekOptions(2026, "regular"), getFantasyWeekOptions(2026, "playoffs")
    ]);
    draftState = draft;
    teams = fantasyTeams;
    const savedMatchups = (await Promise.all([
      getFantasyMatchups(2026, "christmas"), getFantasyMatchups(2026, "regular"), getFantasyMatchups(2026, "playoffs")
    ])).flat();
    const snake = draftState.snake?.length === 8 ? draftState.snake : DEFAULT_TEAMS;
    const scheduleTeams = teams.length ? teams : snake.map((short_code, index) => ({ fantasy_team_id: index + 1, short_code, name: short_code }));
    const teamIdByCode = new Map(scheduleTeams.map((team) => [team.short_code, team.fantasy_team_id]));
    const fallbackMatchups = [...buildOpeningTournamentMatchups(snake).map((row) => ({ ...row, season_type: "christmas" })), ...buildRegularSeasonMatchups(snake).map((row) => ({ ...row, season_type: "regular" }))]
      .map((row) => ({ ...row, fantasy_team_id: teamIdByCode.get(row.team_code), opponent_fantasy_team_id: teamIdByCode.get(row.opponent_team_code) }));
    const savedWeeks = [...christmasWeeks, ...regularWeeks, ...playoffWeeks];
    matchup = resolveDashboardMatchup({
      weeks: savedWeeks.length ? savedWeeks : seasonCalendar(2026),
      matchups: savedMatchups.length ? savedMatchups : fallbackMatchups,
      teams: scheduleTeams
    });
  } catch (error) {
    console.warn("Home dashboard data is unavailable", error.message);
  }
  const ourTeam = teams.find((team) => team.short_code === "AS");
  const roster = await currentTeamPicks({ picks: draftState.picks, teams, teamCode: "AS" });
  let rosterPlayers = [];
  try {
    const [summaries, seasonStats, priorStats, headshots] = await Promise.all([
      getPlayerSummaries(roster.map((pick) => pick.player_id)),
      getPlayerStatAverages(2027, roster.map((pick) => pick.player_id)),
      getPlayerStatAverages(2026, roster.map((pick) => pick.player_id)),
      getPlayerHeadshots(roster.map((pick) => pick.player_id))
    ]);
    const summaryById = new Map(summaries.map((player) => [Number(player.player_id), player]));
    const seasonStatById = new Map(seasonStats.map((player) => [Number(player.player_id), player]));
    const priorStatById = new Map(priorStats.map((player) => [Number(player.player_id), player]));
    const headshotById = new Map(headshots.map((player) => [Number(player.player_id), player.headshot]));
    const positionPick = { C: 0, F: 0, G: 0 };
    rosterPlayers = roster.slice().sort((a, b) => a.pick_number - b.pick_number).map((pick) => {
      const position = pick.drafted_position;
      positionPick[position] += 1;
      const player = summaryById.get(Number(pick.player_id));
      return {
        playerId: pick.player_id,
        position,
        positionPick: positionPick[position],
        name: player ? `${player.first_name} ${player.last_name}` : `Player ${pick.player_id}`,
        headshot: headshotById.get(Number(pick.player_id)) || null,
        team_name: player?.team_name || null,
        games: seasonStatById.get(Number(pick.player_id))?.games_played,
        ppg: seasonStatById.get(Number(pick.player_id))?.ppg == null ? null : Number(seasonStatById.get(Number(pick.player_id)).ppg),
        last5_ppg: seasonStatById.get(Number(pick.player_id))?.last5_ppg,
        mpg: seasonStatById.get(Number(pick.player_id))?.mpg,
        three_pct: seasonStatById.get(Number(pick.player_id))?.three_pt_percentage,
        ft_pct: seasonStatById.get(Number(pick.player_id))?.free_throw_percentage,
        shots_per_game: seasonStatById.get(Number(pick.player_id))?.shots_per_game,
        prev_games: priorStatById.get(Number(pick.player_id))?.games_played,
        prev_starts: priorStatById.get(Number(pick.player_id))?.games_started,
        prev_ppg: priorStatById.get(Number(pick.player_id))?.ppg,
        prev_mpg: priorStatById.get(Number(pick.player_id))?.mpg,
        prev_last5_ppg: priorStatById.get(Number(pick.player_id))?.last5_ppg
      };
    });
  } catch (error) {
    console.warn("Home roster data is unavailable", error.message);
  }
  let sampleLineups = null;
  if (showSample) {
    const samplePicks = draftState.picks.filter((pick) => ["AS", "BJ"].includes(pick.team_code));
    const summaries = await getPlayerSummaries(samplePicks.map((pick) => pick.player_id));
    const nameById = new Map(summaries.map((player) => [Number(player.player_id), `${player.first_name} ${player.last_name}`]));
    const selected = (teamCode) => samplePicks.filter((pick) => pick.team_code === teamCode).map((pick) => ({
      drafted_position: pick.drafted_position,
      name: nameById.get(Number(pick.player_id)) || `Player ${pick.player_id}`
    }));
    sampleLineups = { home: buildSampleLineup(selected("AS")), away: buildSampleLineup(selected("BJ"), 1) };
  }
  const proposals = await getDashboardProposals(matchup.window).catch((error) => {
    console.warn("Home proposals are unavailable", error.message);
    return undefined;
  });
  return <HomeDashboard roster={roster} rosterPlayers={rosterPlayers} teamName={ourTeam?.name || "B Town Sparties"} matchup={matchup} sampleLineups={sampleLineups} proposals={proposals} />;
}
