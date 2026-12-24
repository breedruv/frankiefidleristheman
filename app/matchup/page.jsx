import {
  getFantasyMatchups,
  getFantasyRoster,
  getNcaaTeams,
  getFantasyTeams,
  getFantasyWeekOptions,
  getFantasyLineup,
  getPlayerSummaries,
  getPlayerStatAverages,
  getLatestTeamRatings
} from "../../lib/queries";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabase, hasSupabase } from "../../lib/supabase";
import { normalizeTeam } from "../../lib/draftRules.mjs";
import RosterGroup from "../components/RosterGroup";
import LineupSelector from "../components/LineupSelector";
import { currentMember } from "../../lib/auth";
import { currentPeriod, groupScoringPeriods, periodByKey, periodName, periodOfWindow, windowShortName } from "../../lib/scoringPeriods.mjs";
import AutoSubmitSelect from "../components/AutoSubmitSelect";
import { getDraftState } from "../../lib/draftState";
import { currentTeamPicks, easternToday } from "../../lib/teamRoster";
import { isLineupLocked, lockLabel } from "../../lib/lineupLock.mjs";
import CopyProposalButton from "../components/CopyProposalButton";
import { latestProjections, projectionLabel, projectionTitle } from "../../lib/projections.mjs";

async function saveLineup(formData) {
  "use server";
  if (!hasSupabase || !supabase) {
    return;
  }
  const member = await currentMember();
  if (!member) return;

  const season = Number(formData.get("season"));
  const seasonType = formData.get("season_type")?.toString() || "regular";
  const week = Number(formData.get("week"));
  const fantasyTeamId = Number(formData.get("fantasy_team_id"));
  const lineupMode = formData.get("lineup_mode")?.toString() === "team" ? "team" : "proposal";

  const parseId = (value) => {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  };

  const centerId = parseId(formData.get("center_id"));
  const forward1Id = parseId(formData.get("forward1_id"));
  const forward2Id = parseId(formData.get("forward2_id"));
  const guard1Id = parseId(formData.get("guard1_id"));
  const guard2Id = parseId(formData.get("guard2_id"));
  const t1Id = parseId(formData.get("t1_id"));
  const t2Id = parseId(formData.get("t2_id"));
  const centerGameId = parseId(formData.get("center_game_id"));
  const forward1GameId = parseId(formData.get("forward1_game_id"));
  const forward2GameId = parseId(formData.get("forward2_game_id"));
  const guard1GameId = parseId(formData.get("guard1_game_id"));
  const guard2GameId = parseId(formData.get("guard2_game_id"));
  const t1GameId = parseId(formData.get("t1_game_id"));
  const t2GameId = parseId(formData.get("t2_game_id"));

  const back = (error) => redirect(`/matchup?season=${season}&season_type=${seasonType}&week=${week}&view=${lineupMode}&save_error=${error}`);
  if (!season || !week) back("week");
  // Only the shared team lineup needs the fantasy team row; personal proposals are keyed by member.
  if (lineupMode === "team" && !fantasyTeamId) back("team");
  if (!centerId || !forward1Id || !forward2Id || !guard1Id || !guard2Id || !t1Id || !t2Id) back("incomplete");
  if (new Set([centerId, forward1Id, forward2Id, guard1Id, guard2Id, t1Id, t2Id]).size !== 7) back("duplicate");
  // 1:00 PM ET lock on the window's start date, enforced here for everyone (not only in the browser).
  const { data: lockWeek, error: lockWeekError } = await supabase.from("fantasy_weeks").select("start_date").eq("season", season).eq("season_type", seasonType).eq("week", week).maybeSingle();
  if (lockWeekError) back("1");
  // An unknown window has no lock time, so it is refused rather than saved unlocked.
  if (!lockWeek?.start_date) back("week");
  if (isLineupLocked(lockWeek?.start_date)) back("locked");

  const lineup = {
      season,
      season_type: seasonType,
      week,
      fantasy_team_id: fantasyTeamId,
      center_id: centerId,
      center_game_id: centerGameId,
      forward1_id: forward1Id,
      forward1_game_id: forward1GameId,
      forward2_id: forward2Id,
      forward2_game_id: forward2GameId,
      guard1_id: guard1Id,
      guard1_game_id: guard1GameId,
      guard2_id: guard2Id,
      guard2_game_id: guard2GameId,
      t1_id: t1Id,
      t1_game_id: t1GameId,
      t2_id: t2Id,
      t2_game_id: t2GameId
  };
  if (lineupMode === "team") {
    // The database function takes the window lock, so a window locked on /commissioner (button or first tip-off) is refused.
    const { data: saved, error } = await supabase.rpc("matchup_save_team_lineup", {
      p_season: season, p_season_type: seasonType, p_week: week, p_team: fantasyTeamId, p_lineup: lineup
    });
    if (error) back("1");
    if (!saved?.ok) back(saved?.error === "locked" ? "commissionerlocked" : saved?.error === "invalid" ? "incomplete" : "1");
  } else {
    const proposal = Object.fromEntries(Object.entries(lineup).filter(([key]) => key !== "fantasy_team_id"));
    const { error } = await supabase.from("fantasy_lineup_proposals").upsert(
      [{ ...proposal, member_name: member }],
      { onConflict: "season,season_type,week,member_name" }
    );
    if (error) back("1");
  }

  revalidatePath("/matchup");
  revalidatePath("/");
  if (lineupMode === "team") revalidatePath("/scoreboard");
  redirect(`/matchup?season=${season}&season_type=${seasonType}&week=${week}&view=${lineupMode}&saved=1`);
}

async function copyProposalToTeam(formData) {
  "use server";
  if (!hasSupabase || !supabase) return;
  const member = await currentMember();
  if (!member) return;
  const season = Number(formData.get("season"));
  const seasonType = formData.get("season_type")?.toString() || "regular";
  const week = Number(formData.get("week"));
  const fantasyTeamId = Number(formData.get("fantasy_team_id"));
  const back = (error) => redirect(`/matchup?season=${season}&season_type=${seasonType}&week=${week}&view=proposal&save_error=${error}`);
  if (!season || !week || !fantasyTeamId) back("week");
  // Same 1:00 PM ET lock as a normal save.
  const { data: lockWeek, error: lockWeekError } = await supabase.from("fantasy_weeks").select("start_date").eq("season", season).eq("season_type", seasonType).eq("week", week).maybeSingle();
  if (lockWeekError) back("1");
  if (!lockWeek?.start_date) back("week");
  if (isLineupLocked(lockWeek.start_date)) back("locked");
  const { data: proposal, error: proposalError } = await supabase.from("fantasy_lineup_proposals").select("*").eq("season", season).eq("season_type", seasonType).eq("week", week).eq("member_name", member).maybeSingle();
  if (proposalError) back("1");
  if (!proposal) back("noproposal");
  const keep = ["center", "forward1", "forward2", "guard1", "guard2", "t1", "t2"].flatMap((slot) => [`${slot}_id`, `${slot}_game_id`]);
  const lineup = { season, season_type: seasonType, week, fantasy_team_id: fantasyTeamId, ...Object.fromEntries(keep.map((key) => [key, proposal[key] ?? null])) };
  const { data: saved, error } = await supabase.rpc("matchup_save_team_lineup", {
    p_season: season, p_season_type: seasonType, p_week: week, p_team: fantasyTeamId, p_lineup: lineup
  });
  if (error) back("1");
  if (!saved?.ok) back(saved?.error === "locked" ? "commissionerlocked" : saved?.error === "invalid" ? "incomplete" : "1");
  revalidatePath("/matchup");
  revalidatePath("/");
  revalidatePath("/scoreboard");
  redirect(`/matchup?season=${season}&season_type=${seasonType}&week=${week}&view=team&saved=copied`);
}

export const dynamic = "force-dynamic";

const formatDate = (value) => {
  if (!value) return "--";
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${month}/${day}/${year}`;
};

const formatShortDate = (value) => {
  if (!value) return "--";
  const [year, month, day] = value.split("-");
  if (!month || !day) return value;
  return `${Number(month)}/${Number(day)}`;
};

const normalizePosition = (value) => {
  if (!value) {
    return "";
  }
  const normalized = value.toString().trim().toLowerCase();
  if (["c", "center", "centers"].includes(normalized)) return "C";
  if (["f", "forward", "forwards"].includes(normalized)) return "F";
  if (["g", "guard", "guards"].includes(normalized)) return "G";
  return "";
};


const parseGameTimeMs = (game) => {
  if (game?.game_datetime) {
    const ms = Date.parse(game.game_datetime);
    if (!Number.isNaN(ms)) return ms;
  }
  if (game?.game_date) {
    const ms = Date.parse(`${game.game_date}T00:00:00Z`);
    if (!Number.isNaN(ms)) return ms;
  }
  return null;
};

export default async function MatchupPage({ searchParams }) {
  const resolvedSearchParams = await searchParams;
  const season = Number(resolvedSearchParams?.season) || 2026;
  const savedWeeksByPhase = await Promise.all(["christmas", "regular", "playoffs"].map((phase) => getFantasyWeekOptions(season, phase)));
  const allWeeks = savedWeeksByPhase.flat().map((week) => ({ ...week, week: Number(week.week) }));
  // One list of scoring periods in date order (windows with the same dates are one entry, Regular first), as on the
  // Scoreboard (tasks/group-christmas-regular.md). A link that names a window (season_type and week: saves, lineup
  // links) opens exactly that window. Otherwise the picker's period opens on its first window (Regular), or the
  // competition named by season_type when the period has it. With neither, today's (or the next) period.
  const periods = groupScoringPeriods(allWeeks);
  const requestedType = typeof resolvedSearchParams?.season_type === "string" ? resolvedSearchParams.season_type : null;
  const requestedWeek = Number(resolvedSearchParams?.week) || null;
  const linkedPeriod = requestedType && requestedWeek ? periodOfWindow(periods, requestedType, requestedWeek) : null;
  const period = linkedPeriod
    || periodByKey(periods, typeof resolvedSearchParams?.period === "string" ? resolvedSearchParams.period : null)
    || currentPeriod(periods, easternToday());
  const selectedWeek = (linkedPeriod && period.windows.find((week) => week.season_type === requestedType && week.week === requestedWeek))
    || (requestedType && period?.windows.find((week) => week.season_type === requestedType))
    || period?.windows[0]
    || null;
  const seasonType = selectedWeek?.season_type || "regular";
  const selectedWeekNumber = selectedWeek?.week ?? null;
  const matchupsByType = new Map(await Promise.all(
    [...new Set((period?.windows || []).map((week) => week.season_type))].map(async (type) => [type, await getFantasyMatchups(season, type)])
  ));
  const matchups = matchupsByType.get(seasonType) || [];
  const fantasyTeams = await getFantasyTeams();
  const teamId = fantasyTeams.find((team) => normalizeTeam(team.short_code) === "AS")?.fantasy_team_id ?? null;
  const ncaaTeams = await getNcaaTeams();
  const teamAbbrById = new Map(
    ncaaTeams.map((team) => [
      team.team_id,
      team.abbreviation || team.short_display_name || team.display_name || team.name
    ])
  );
  const teamAbbrByIdObject = Object.fromEntries(teamAbbrById);
  const teamNameById = new Map(
    fantasyTeams.map((team) => [team.fantasy_team_id, team.name || team.short_code])
  );
  const currentMatchup = matchups.find(
    (row) => row.week === selectedWeekNumber && row.fantasy_team_id === teamId
  );
  const opponentName = currentMatchup
    ? teamNameById.get(currentMatchup.opponent_fantasy_team_id) ?? `Team ${currentMatchup.opponent_fantasy_team_id}`
    : null;
  // In an overlap period both competitions' opponents are shown on the competition tabs.
  const opponentIn = (week) => {
    const row = (matchupsByType.get(week.season_type) || []).find((item) => item.week === week.week && item.fantasy_team_id === teamId);
    return row ? teamNameById.get(row.opponent_fantasy_team_id) ?? `Team ${row.opponent_fantasy_team_id}` : null;
  };

  const draftState = await getDraftState();
  const teamPicks = await currentTeamPicks({
    picks: draftState.picks,
    teams: fantasyTeams,
    teamCode: "AS",
    asOf: selectedWeek?.end_date ?? easternToday()
  });
  const playerIds = [...new Set(teamPicks.map((pick) => Number(pick.player_id)).filter(Number.isInteger))];
  const [storedRoster, playerSummaries, seasonStats, identityResult, teamRatings] = playerIds.length
    ? await Promise.all([
        getFantasyRoster({ teamId }),
        getPlayerSummaries(playerIds),
        getPlayerStatAverages(2027, playerIds),
        supabase.from("players").select("player_id,first_name,last_name,team_id,position,headshot").in("player_id", playerIds),
        getLatestTeamRatings("kenpom")
      ])
    : [[], [], [], { data: [] }, new Map()];
  const storedById = new Map(storedRoster.map((player) => [Number(player.player_id), player]));
  const summaryById = new Map(playerSummaries.map((player) => [Number(player.player_id), player]));
  const statsById = new Map(seasonStats.map((player) => [Number(player.player_id), player]));
  const identityById = new Map((identityResult.data || []).map((player) => [Number(player.player_id), player]));
  const roster = teamPicks.map((pick) => {
    const id = Number(pick.player_id);
    const stored = storedById.get(id) || {};
    const summary = summaryById.get(id) || {};
    const identity = identityById.get(id) || {};
    const stats = statsById.get(id) || {};
    return {
      ...stored,
      ...summary,
      ...identity,
      player_id: id,
      player_position: pick.drafted_position,
      team_id: identity.team_id ?? stored.team_id,
      team_name: summary.team_name ?? stored.team_name ?? pick.college_team_name,
      headshot: identity.headshot || stored.headshot || pick.headshot || null,
      ppg: stats.ppg ?? null,
      last5_ppg: stats.last5_ppg ?? null,
      mpg: stats.mpg ?? null
    };
  });
  const centers = roster.filter((player) => normalizePosition(player.player_position) === "C");
  const forwards = roster.filter((player) => normalizePosition(player.player_position) === "F");
  const guards = roster.filter((player) => normalizePosition(player.player_position) === "G");
  const existingLineup = selectedWeekNumber
    ? await getFantasyLineup({ season, seasonType, week: selectedWeekNumber, teamId })
    : null;
  const member = await currentMember();
  const { data: proposals = [] } = selectedWeekNumber && hasSupabase && supabase
    ? await supabase.from("fantasy_lineup_proposals").select("*").eq("season", season).eq("season_type", seasonType).eq("week", selectedWeekNumber)
    : { data: [] };
  const proposalByMember = Object.fromEntries(proposals.map((row) => [row.member_name, row]));
  const selectedView = resolvedSearchParams?.view === "team" ? "team" : "proposal";
  const activeLineup = selectedView === "team" ? existingLineup : proposalByMember[member];
  const teamIds = [...new Set(roster.map((player) => Number(player.team_id)).filter(Number.isInteger))];
  const scheduleColumns = "game_id,game_date,game_datetime,season,status,home_team_id,home_team_name,away_team_id,away_team_name";
  const [homeGames, awayGames] = selectedWeek && teamIds.length && supabase
    ? await Promise.all([
        supabase.from("games").select(scheduleColumns).gte("game_date", selectedWeek.start_date).lte("game_date", selectedWeek.end_date).in("home_team_id", teamIds),
        supabase.from("games").select(scheduleColumns).gte("game_date", selectedWeek.start_date).lte("game_date", selectedWeek.end_date).in("away_team_id", teamIds)
      ])
    : [{ data: [] }, { data: [] }];
  const gamesById = new Map([...(homeGames.data || []), ...(awayGames.data || [])].map((game) => [Number(game.game_id), game]));
  const weekScheduleAll = [...gamesById.values()].flatMap((game) => roster.flatMap((player) => {
    const playerTeam = Number(player.team_id);
    const isHome = playerTeam === Number(game.home_team_id);
    const isAway = playerTeam === Number(game.away_team_id);
    if (!isHome && !isAway) return [];
    return [{
      ...game,
      player_id: player.player_id,
      first_name: player.first_name,
      last_name: player.last_name,
      player_position: player.player_position,
      opponent_id: isHome ? game.away_team_id : game.home_team_id,
      opponent_name: isHome ? game.away_team_name : game.home_team_name,
      home_away: isHome ? "Home" : "Away"
    }];
  }));
  // Advisory projections (member-only page, server read). A missing table or no rows just means nothing to show.
  const projectionGameIds = [...new Set(weekScheduleAll.map((game) => Number(game.game_id)).filter(Number.isInteger))];
  // The view holds only the newest run per player and game, so nightly history never pushes rows past the REST row limit.
  const projectionResult = projectionGameIds.length && playerIds.length && hasSupabase && supabase
    ? await supabase.from("player_projections_latest")
        .select("player_id,game_id,projected_pts,low_pts,high_pts,chance_plays,model_version,run_at")
        .in("game_id", projectionGameIds).in("player_id", playerIds)
    : { data: [] };
  if (projectionResult.error) console.warn(`Projections unavailable: ${projectionResult.error.message}`);
  const projectionRowsShown = projectionResult.error ? [] : projectionResult.data || [];
  const projections = latestProjections(projectionRowsShown);
  const projectionUpdatedAt = projectionRowsShown.reduce((newest, row) => (!newest || row.run_at > newest ? row.run_at : newest), null);
  const startLocked = isLineupLocked(selectedWeek?.start_date);
  // The /commissioner lock (Lock week button, or the first tip-off of a saved lineup) also freezes the official team lineup.
  // Asking the database records a due automatic lock, as the commissioner page does. Proposals stay under the 1:00 PM rule only.
  let commissionerLocked = false;
  if (selectedWeek && hasSupabase && supabase) {
    const { data: lockState } = await supabase.rpc("commissioner_sync_lock", { p_season: season, p_season_type: seasonType, p_week: selectedWeekNumber });
    commissionerLocked = lockState === true;
  }
  const lineupLocked = selectedView === "team" ? startLocked || commissionerLocked : startLocked;
  const officialLocked = startLocked || commissionerLocked;
  // Past the lock the editor stays visible but read-only: every roster player counts as locked.
  const lockedPlayerIds = lineupLocked ? roster.map((player) => String(player.player_id)) : [];

  const opponentOptionsByPlayerId = {};
  weekScheduleAll.forEach((game) => {
    if (!game?.player_id || !game?.opponent_id) return;
    const key = String(game.player_id);
    opponentOptionsByPlayerId[key] ||= [];
    const id = String(game.opponent_id);
    if (!opponentOptionsByPlayerId[key].some((opponent) => opponent.id === id)) {
      opponentOptionsByPlayerId[key].push({ id, label: teamAbbrById.get(game.opponent_id) ?? game.opponent_name ?? `Team ${id}` });
    }
  });

  const gameOptionsByPlayerId = {};
  if (selectedWeek) {
    const grouped = new Map();
    weekScheduleAll.forEach((game) => {
      if (!game?.player_id) return;
      const key = String(game.player_id);
      if (!grouped.has(key)) {
        grouped.set(key, []);
      }
      grouped.get(key).push(game);
    });

    grouped.forEach((games, playerId) => {
      const sorted = [...games].sort((a, b) => {
        const aTime = parseGameTimeMs(a);
        const bTime = parseGameTimeMs(b);
        if (aTime && bTime) return aTime - bTime;
        if (aTime) return -1;
        if (bTime) return 1;
        return String(a?.game_id ?? "").localeCompare(String(b?.game_id ?? ""));
      });
      gameOptionsByPlayerId[playerId] = sorted.map((game) => {
        const opponent =
          teamAbbrById.get(game.opponent_id) ??
          game.opponent_name ??
          "--";
        const opponentRating = teamRatings.get(Number(game.opponent_id)) || {};
        const location = game.home_away ? ` (${game.home_away})` : "";
        const projection = projections.get(`${playerId}:${game.game_id}`);
        const projected = projectionLabel(projection);
        const matchupLabel = game.home_away === "Away" ? `@${opponent}` : `vs ${opponent}`;
        return {
          value: String(game.game_id),
          label: `${formatShortDate(game.game_date)} ${matchupLabel}${location}${projected ? ` · ${projected}` : ""}`,
          projection_label: projected || null,
          projection_title: projectionTitle(projection) || null,
          date_label: formatShortDate(game.game_date),
          game_id: game.game_id,
          game_date: game.game_date,
          opponent,
          opponent_defense_rank: opponentRating.drtg_rank ?? null,
          opponent_defense_rating: opponentRating.drtg ?? null,
          home_away: game.home_away,
          status: game.status
        };
      });
    });
  }

  return (
    <div className="page">
      <section className="section">
        <div className="section-title">
          <h2>Fantasy Matchup</h2>
          <span className="section-subtitle">{selectedWeek ? `${selectedWeek.label} · ${formatDate(selectedWeek.start_date)}–${formatDate(selectedWeek.end_date)}` : "Select a scoring window"}</span>
        </div>
        <AutoSubmitSelect
          key={`${period?.key}-${seasonType}`}
          className="week-picker"
          name="period"
          options={periods.map((item) => ({ value: item.key, label: `${periodName(item)} (${formatDate(item.start_date)} -> ${formatDate(item.end_date)})` }))}
          defaultValue={period?.key ?? ""}
          hiddenInputs={{ season }}
        />
        {period && period.windows.length > 1 ? (
          <div className="lineup-view-switch" role="group" aria-label="Competition">
            {period.windows.map((week) => {
              const opponent = opponentIn(week);
              return (
                <a key={`${week.season_type}-${week.week}`} className={week.season_type === seasonType && week.week === selectedWeekNumber ? "solid-pill" : "ghost-pill"} href={`/matchup?season=${season}&season_type=${week.season_type}&week=${week.week}&view=${selectedView}`}>
                  {`${windowShortName(week)}${opponent ? ` · vs ${opponent}` : ""}`}
                </a>
              );
            })}
          </div>
        ) : null}
        <p className="section-subtitle">
          {selectedWeek
            ? `${windowShortName(selectedWeek)}: ${formatDate(selectedWeek.start_date)} -> ${formatDate(selectedWeek.end_date)}`
            : "PPG excludes games with MIN = 0."}
        </p>
      </section>
      <section className="section">
        <div className="card upcoming-matchup">
          <div className="section-title">
            <h2>{selectedView === "proposal" ? `${member || "My"} Proposal` : "A/S Team Lineup"}</h2>
            <span className="section-subtitle">
              {opponentName
                ? `${windowShortName(selectedWeek)} vs ${opponentName}`
                : "Matchup scoring will appear once lineups are recorded."}
            </span>
          </div>
          {resolvedSearchParams?.saved ? (
            <p className="lineup-success lineup-status" role="status">{resolvedSearchParams.saved === "copied" ? `Copied your proposal to the A/S Team Lineup for Week ${selectedWeekNumber}.` : `${selectedView === "proposal" ? `${member || "Your"} proposal` : "Team lineup"} saved for Week ${selectedWeekNumber}.`}</p>
          ) : null}
          {resolvedSearchParams?.save_error ? (
            <p className="lineup-locked lineup-status" role="alert">{{
              incomplete: "Not saved: fill all seven slots (C, F, F, G, G, T1, T2).",
              duplicate: "Not saved: each player can fill only one slot.",
              team: "Not saved: the A/S fantasy team is missing from fantasy_teams.",
              week: "Not saved: choose a scoring window first.",
              locked: "Not saved: this window's lineups locked at 1:00 PM ET on its first day.",
              commissionerlocked: "Not saved: this window is locked on the commissioner page. Corrections go through Admin, SQL or the importer.",
              noproposal: "Nothing copied: save your proposal first."
            }[resolvedSearchParams.save_error] || "Unable to save. The database rejected the lineup."}</p>
          ) : null}
          <p className="lineup-editing">
            {selectedView === "proposal"
              ? <>Editing <strong>{member || "your"} proposal</strong>: a personal draft. It does not count until you copy it to the Team Lineup.</>
              : <>Editing the <strong>A/S Team Lineup</strong>: the official lineup that is scored.</>}
          </p>
          <div className="lineup-view-switch" role="group" aria-label="Choose lineup to edit">
            <a className={selectedView === "proposal" ? "solid-pill" : "ghost-pill"} href={`/matchup?season=${season}&season_type=${seasonType}&week=${selectedWeekNumber}&view=proposal`}>{member || "My"} Proposal</a>
            <a className={selectedView === "team" ? "solid-pill" : "ghost-pill"} href={`/matchup?season=${season}&season_type=${seasonType}&week=${selectedWeekNumber}&view=team`}>Team Lineup</a>
          </div>
          <div className="section">
            <div>
              <span className="tag">Week</span>
              <h3>{selectedWeekNumber ? `Week ${selectedWeekNumber}` : "Week TBD"}</h3>
              <p className="section-subtitle">
                Use the roster table below to verify starters and tiebreakers.
              </p>
            </div>
          </div>

          <div className="matchup-divider" />

          <div className="section-title">
            <h2>Starting Lineup</h2>
            <span className="section-subtitle">Select 1C, 2F, 2G + T1/T2</span>
          </div>
          <form className="section lineup-form" action={saveLineup}>
            <input type="hidden" name="season" value={season} />
            <input type="hidden" name="season_type" value={seasonType} />
            <input type="hidden" name="week" value={selectedWeekNumber ?? ""} />
            <input type="hidden" name="fantasy_team_id" value={teamId} />
            <input type="hidden" name="lineup_mode" value={selectedView} />
            <LineupSelector
              key={`${season}-${seasonType}-${selectedWeekNumber ?? "na"}-${selectedView}`}
              centers={centers}
              forwards={forwards}
              guards={guards}
              allPlayers={roster}
              teamAbbrById={teamAbbrByIdObject}
              initialLineup={activeLineup}
              member={member}
              ownProposal={proposalByMember[member]}
              otherProposal={proposalByMember[member === "Andrew" ? "Sam" : "Andrew"]}
              teamLineup={existingLineup}
              lineupMode={selectedView}
              lockedPlayerIds={lockedPlayerIds}
              gameOptionsByPlayerId={gameOptionsByPlayerId}
            />
            <div>
              <button className="solid-pill" type="submit" disabled={!selectedWeekNumber || !member || lineupLocked}>
                Save {selectedView === "proposal" ? "Proposal" : "Team Lineup"}
              </button>
            </div>
            {selectedWeek ? (
              <p className="lineup-locked">{lineupLocked ? (commissionerLocked && selectedView === "team" && !startLocked ? "The commissioner page has locked this window. Corrections go through the back end." : `Lineups locked ${lockLabel(selectedWeek.start_date)}. Corrections go through the back end.`) : `Lineups lock ${lockLabel(selectedWeek.start_date)}.`}</p>
            ) : null}
          </form>
          {selectedView === "proposal" && member ? (
            <form className="lineup-copy" action={copyProposalToTeam}>
              <input type="hidden" name="season" value={season} />
              <input type="hidden" name="season_type" value={seasonType} />
              <input type="hidden" name="week" value={selectedWeekNumber ?? ""} />
              <input type="hidden" name="fantasy_team_id" value={teamId} />
              <CopyProposalButton disabled={!selectedWeekNumber || officialLocked || !proposalByMember[member]} />
              {!proposalByMember[member] ? <small className="section-subtitle"> Save your proposal first.</small> : null}
            </form>
          ) : null}
        </div>
      </section>



      <section className="section">
        <div className="card matchup-roster-card">
          <div className="section-title">
            <h2>Roster</h2>
            <span className="section-subtitle">Players and available games in this scoring window</span>
          </div>
          {projectionUpdatedAt ? (
            <p className="section-subtitle">
              Proj: model points projection, updated {new Date(projectionUpdatedAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })} ET. A guide only; it never affects scoring.
            </p>
          ) : null}
          <RosterGroup title="Centers" rows={centers} teamAbbrById={teamAbbrByIdObject} opponentOptionsByPlayerId={opponentOptionsByPlayerId} gamesByPlayerId={gameOptionsByPlayerId} />
          <RosterGroup title="Forwards" rows={forwards} teamAbbrById={teamAbbrByIdObject} opponentOptionsByPlayerId={opponentOptionsByPlayerId} gamesByPlayerId={gameOptionsByPlayerId} />
          <RosterGroup title="Guards" rows={guards} teamAbbrById={teamAbbrByIdObject} opponentOptionsByPlayerId={opponentOptionsByPlayerId} gamesByPlayerId={gameOptionsByPlayerId} />
        </div>
      </section>
    </div>
  );
}
