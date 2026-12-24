import {
  getFantasyWeekOptions,
  getFantasyMatchups,
  getFantasyTeams,
  getFantasyLineupDetails
} from "../../lib/queries";
import { currentMember } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { latestProjections, projectionLabel } from "../../lib/projections.mjs";
import { percentLabel, sideEstimate, winChance } from "../../lib/winChance.mjs";
import AutoSubmitSelect from "../components/AutoSubmitSelect";
import LiveRefresh from "../components/LiveRefresh";
import TodayHighlight from "../components/TodayHighlight";
import { sampleScoreboard } from "../../lib/sampleScoreboard.mjs";
import { formatSlot, gameState, liveGameCount, starterSummary } from "../../lib/scoreboardFocus.mjs";
import { windowBadges } from "../../lib/scoreboardBadges.mjs";
import {
  groupScoringPeriods, periodName, resolvePeriod, unpairedTeams, windowTitle
} from "../../lib/scoringPeriods.mjs";
import { easternGameDay } from "../../lib/liveScoring.mjs";
import { DRAFT_SEASON } from "../../lib/draftRules.mjs";
import styles from "./Scoreboard.module.css";

export const dynamic = "force-dynamic";

const PHASES = ["christmas", "regular", "playoffs"];
const SLOTS = ["C", "F1", "F2", "G1", "G2", "T1", "T2"];

const formatDay = (value) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
  .format(new Date(`${value}T12:00:00Z`));

const playerName = (row) => row?.last_name?.trim() || row?.first_name?.trim() || "—";

// One value per query-string key; a repeated key keeps the first.
const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function ScoreboardPage({ searchParams }) {
  const params = await searchParams;
  const isSample = process.env.NODE_ENV !== "production" && params?.sample === "scoreboard";
  const sample = isSample ? sampleScoreboard() : null;
  const season = Number(params?.season) || DRAFT_SEASON;
  // The ET game day runs until 4am, so a late game stays "today" past midnight. The sample is fixed on Nov. 22.
  const today = isSample ? "2026-11-22" : easternGameDay(new Date()).iso;

  const weeks = isSample
    ? [sample.week]
    : (await Promise.all(PHASES.map((phase) => getFantasyWeekOptions(season, phase)))).flat();
  const periods = groupScoringPeriods(weeks);

  // The picker sends "period" (the period's start date). Older links send "round=phase:week" or season_type and week.
  const [roundPhase, roundWeek] = typeof first(params?.round) === "string" ? first(params.round).split(":") : [];
  const requestedType = roundPhase || (typeof first(params?.season_type) === "string" ? first(params.season_type) : null);
  const requestedWeek = roundWeek || first(params?.week) || null;
  const { period, openType } = resolvePeriod(periods, {
    periodKey: typeof first(params?.period) === "string" ? first(params.period) : null,
    seasonType: requestedType,
    week: requestedWeek,
    day: today
  });

  const teams = isSample ? sample.teams : await getFantasyTeams();
  const teamName = new Map(teams.map((team) => [team.fantasy_team_id, team.short_code || team.name]));
  const teamIds = teams.map((team) => team.fantasy_team_id).sort((a, b) => a - b);

  // One section per window in the period (Regular first, then Christmas). Each reads its own matchups and lineups.
  const matchupsByType = new Map();
  const sections = period ? await Promise.all(period.windows.map(async (window) => {
    const weekNumber = Number(window.week);
    if (!matchupsByType.has(window.season_type)) {
      matchupsByType.set(window.season_type, isSample ? sample.matchups : getFantasyMatchups(season, window.season_type));
    }
    const matchups = await matchupsByType.get(window.season_type);
    // Each pairing is stored once per team; show it once, lower team number on the left.
    const pairs = new Map();
    for (const row of matchups) {
      if (Number(row.week) !== weekNumber || !row.fantasy_team_id || !row.opponent_fantasy_team_id) continue;
      const pair = [row.fantasy_team_id, row.opponent_fantasy_team_id].sort((a, b) => a - b);
      pairs.set(pair.join("-"), pair);
    }
    const cards = [...pairs.values()].sort((a, b) => a[0] - b[0]);
    const lineups = isSample ? sample.lineupDetails : new Map(await Promise.all(
      cards.flat().map(async (teamId) => [
        teamId,
        await getFantasyLineupDetails({ season, seasonType: window.season_type, week: weekNumber, teamId })
      ])
    ));
    return { window, cards, lineups };
  })) : [];

  // Projected totals and win chance: Andrew's and Sam's accounts only (a commissioner PIN is not enough).
  const member = isSample ? null : await currentMember();
  const showProjections = member === "Andrew" || member === "Sam";
  let projections = new Map();
  if (showProjections && supabase) {
    const rows = sections.flatMap((section) => [...section.lineups.values()].flat()).filter((row) => row.player_id && row.game_date);
    const playerIds = [...new Set(rows.map((row) => Number(row.player_id)))];
    const dates = rows.map((row) => row.game_date).sort();
    if (playerIds.length) {
      const { data, error } = await supabase.from("player_projections_latest")
        .select("player_id,game_date,projected_pts,low_pts,high_pts,chance_plays,model_version,run_at")
        .in("player_id", playerIds).gte("game_date", dates[0]).lte("game_date", dates[dates.length - 1]);
      if (error) console.warn(`Projections unavailable: ${error.message}`);
      else projections = latestProjections((data || []).map((row) => ({ ...row, game_id: row.game_date })));
    }
  }
  const projectionFor = (row) => projections.get(`${row.player_id}:${row.game_date}`);

  // W and OW badges: a frozen window shows what was recorded; otherwise they come from the lineups with the recorder's rules.
  // A read failure (table not set up, no service key) falls back to the live calculation.
  // `has_box`: the final box score exists in player_games (the recorder's proof that a game finished); live-feed points
  // alone do not count. Matched by player and tip day (a day either side covers a UTC-dated box score). If the read
  // fails, final games count as not yet confirmed.
  const finalRows = sections.flatMap((section) => [...section.lineups.values()].flat())
    .filter((row) => row.player_id && row.game_date && gameState(row.status) === "final");
  if (finalRows.length && !isSample && supabase) {
    const boxDays = new Set();
    try {
      const ids = [...new Set(finalRows.map((row) => row.player_id))];
      const dates = finalRows.map((row) => row.game_date).sort();
      const from = new Date(`${dates[0]}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 1);
      const to = new Date(`${dates[dates.length - 1]}T12:00:00Z`); to.setUTCDate(to.getUTCDate() + 1);
      const { data, error } = await supabase.from("player_games").select("player_id,game_date")
        .in("player_id", ids).gte("game_date", from.toISOString().slice(0, 10)).lte("game_date", to.toISOString().slice(0, 10));
      if (!error) for (const box of data || []) boxDays.add(`${box.player_id}:${String(box.game_date).slice(0, 10)}`);
      else console.warn(`Box scores unavailable: ${error.message}`);
    } catch (error) {
      console.warn(`Box scores unavailable: ${error.message}`);
    }
    const shift = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    for (const row of finalRows) {
      row.has_box = [-1, 0, 1].some((n) => boxDays.has(`${row.player_id}:${shift(row.game_date, n)}`));
    }
  }

  const recordedFor = async (window) => {
    if (isSample || !supabase) return null;
    try {
      const key = { season, season_type: window.season_type, week: Number(window.week) };
      const state = await supabase.from("fantasy_result_windows").select("state").match(key).maybeSingle();
      if (state.error) return null;
      const frozen = state.data?.state === "frozen";
      const [results, scores] = await Promise.all([
        supabase.from("fantasy_matchup_results").select("team_a,team_b,status,winner,override_winner").match(key),
        frozen ? supabase.from("fantasy_team_window_scores").select("fantasy_team_id,overall_win").match(key) : { data: [] }
      ]);
      // A live window still honors a member's override; a frozen one whose record cannot be read shows no badges.
      if (results.error || scores.error) return frozen ? { frozen: true, failed: true, results: [], scores: [] } : null;
      return { frozen, results: results.data || [], scores: scores.data || [] };
    } catch {
      return null;
    }
  };
  const badgesByWindow = new Map(await Promise.all(sections.map(async (section) => [
    `${section.window.season_type}-${section.window.week}`,
    windowBadges({ window: section.window, cards: section.cards, lineups: section.lineups, today, teamCount: teams.length, recorded: await recordedFor(section.window) })
  ])));

  const openGame = Number(first(params?.game));
  const liveGames = liveGameCount(sections.flatMap((section) => [...section.lineups.values()]));

  const periodOptions = periods.map((item) => ({
    value: item.key,
    // Short names keep the dates visible on a phone.
    label: `${periodName(item)} · ${formatDay(item.start_date)} – ${formatDay(item.end_date)}`
  }));

  const renderPlayer = (row, slot, side) => (
    <div className={`${styles.player} ${side} ${slot.today && slot.state === "upcoming" ? styles.today : ""}`}>
      <strong>{playerName(row)}</strong>
      <b>{slot.points}</b>
      <span className={styles.matchupLine}>{slot.matchup}</span>
      <span className={`${styles.statusLine} ${styles[slot.state] || ""}`}>{slot.status}</span>
      {showProjections && ["upcoming", "live"].includes(slot.state) && projectionFor(row) ? (
        <span className={styles.projLine} title="Model projection. A guide only; it never affects scoring.">{projectionLabel(projectionFor(row))}</span>
      ) : null}
    </div>
  );

  const sidesOf = (lineups, left, right, ended = false) => [left, right].map((teamId) => {
    const rows = lineups.get(teamId) || [];
    return { id: teamId, name: teamName.get(teamId) ?? `Team ${teamId}`, bySlot: new Map(rows.map((row) => [row.slot, row])), ...starterSummary(rows, { ended }) };
  });
  const average = (side) => `${side.average === null ? "—" : side.average.toFixed(1)} avg`;
  const remaining = (side) => `${side.playing} playing · ${side.toPlay} to play`;
  const teamLabel = (side) => (
    <span className={styles.team}>
      <strong>
        {side.live && <span className={styles.liveDot} role="img" aria-label="Has a player live" title="Live" />}
        {side.name}
      </strong>
      <small>{average(side)}</small>
      <small>{remaining(side)}</small>
    </span>
  );
  // `badges` is { winners, ow } for the window the card belongs to; OW replaces W for a team that has both.
  const score = (side, other, badges) => (
    <span className={styles.scoreCell}>
      <span className={`${styles.score} ${side.total > other.total ? styles.leading : ""}`}>{side.total}</span>
      <span className={styles.badges}>
        {badges?.ow.has(side.id)
          ? <abbr className={styles.badge} title="Overall Win">OW</abbr>
          : badges?.winners.has(side.id) && <abbr className={styles.badge} title="Win">W</abbr>}
      </span>
    </span>
  );
  const windowEnded = (window) => Boolean(window.end_date) && window.end_date < today;

  const renderCard = ({ window, lineups }, [left, right], index, { open }) => {
    const [a, b] = sidesOf(lineups, left, right, windowEnded(window));
    const badges = badgesByWindow.get(`${window.season_type}-${window.week}`);
    let outlook = null;
    if (showProjections) {
      const estimateA = sideEstimate(lineups.get(left) || [], projectionFor);
      const estimateB = sideEstimate(lineups.get(right) || [], projectionFor);
      const chanceA = winChance(estimateA, estimateB);
      const settled = estimateA.sd === 0 && estimateB.sd === 0;
      const complete = estimateA.known && estimateB.known;
      outlook = (
        <span className={styles.outlook} title="Model projection of each starting five. A guide only; it never affects scoring.">
          {complete ? (
            <>
              <b>{percentLabel(chanceA, settled)}</b> {a.name} · proj {estimateA.mean.toFixed(0)}–{estimateB.mean.toFixed(0)} · {b.name} <b>{percentLabel(1 - chanceA, settled)}</b>
            </>
          ) : "Projection incomplete: some starters have no model projection yet"}
        </span>
      );
    }
    return (
      <details className={styles.matchup} key={`${window.season_type}-${window.week}-${left}-${right}`} open={open || openGame === index + 1 || undefined}>
        <summary className={styles.summary}>
          {teamLabel(a)}
          {score(a, b, badges)}
          <span className={styles.chevron} aria-hidden="true">▼</span>
          {score(b, a, badges)}
          {teamLabel(b)}
          {outlook}
        </summary>
        <ul className={styles.rows}>
          {SLOTS.flatMap((slotName) => {
            const rows = [a.bySlot.get(slotName), b.bySlot.get(slotName)];
            const [slotA, slotB] = rows.map((row) => formatSlot(row, today));
            return [
              slotName === "T1" && <li className={styles.divider} key="divider">Tiebreakers</li>,
              <li className={styles.row} key={slotName}>
                {renderPlayer(rows[0], slotA, "")}
                <span className={styles.slot}>{slotName}</span>
                {renderPlayer(rows[1], slotB, styles.right)}
              </li>
            ];
          })}
        </ul>
      </details>
    );
  };

  // In an overlap period the Christmas section starts collapsed to one line (Regular is what most people follow).
  // An older Christmas link opens it. A Christmas-only period shows its games open.
  const renderSection = (section) => {
    const { window, cards, lineups } = section;
    const christmasOverlap = period.windows.length > 1 && window.season_type === "christmas";
    const collapsed = christmasOverlap && cards.length > 0;
    const notPlaying = window.season_type === "christmas" && cards.length > 0 ? unpairedTeams(teamIds, cards) : [];
    let body;
    if (cards.length === 0) {
      body = <p className={`card ${styles.notice}`}>No matchups for this round yet.</p>;
    } else if (collapsed) {
      const [a, b] = cards.length === 1 ? sidesOf(lineups, cards[0][0], cards[0][1], windowEnded(window)) : [];
      const badges = badgesByWindow.get(`${window.season_type}-${window.week}`);
      body = (
        <details className={styles.xmas} open={openType === "christmas" || undefined}>
          <summary className={styles.xmasSummary}>
            {a ? (
              <>
                <span className={styles.xmasTeam}>{a.live && <span className={styles.liveDot} aria-hidden="true" />}{a.name}</span>
                {score(a, b, badges)}
                <span />
                {score(b, a, badges)}
                <span className={`${styles.xmasTeam} ${styles.xmasRight}`}>{b.live && <span className={styles.liveDot} aria-hidden="true" />}{b.name}</span>
              </>
            ) : (
              <span className={styles.xmasMany}>{cards.length} matchups</span>
            )}
            <span className={styles.toggle}>
              <span className={styles.showText}>Show scores ▾</span>
              <span className={styles.hideText}>Hide scores ▴</span>
            </span>
          </summary>
          <div className={styles.xmasBody}>
            {cards.map((pair, index) => renderCard(section, pair, index, { open: true }))}
          </div>
        </details>
      );
    } else {
      body = cards.map((pair, index) => renderCard(section, pair, index, { open: false }));
    }
    return (
      <div className={styles.section} key={`${window.season_type}-${window.week}`}>
        <div className={styles.compHeader}>
          <h3>{windowTitle(window)}</h3>
          <span>{formatDay(window.start_date)} – {formatDay(window.end_date)}</span>
        </div>
        {body}
        {notPlaying.length > 0 && (
          <p className={styles.info}><b>Not in a game this round:</b> {notPlaying.map((id) => teamName.get(id) ?? `Team ${id}`).join(", ")}</p>
        )}
      </div>
    );
  };

  return (
    <div className="page">
      <section className={styles.board}>
        <div className={styles.heading}>
          <h2>Scoreboard</h2>
          <LiveRefresh liveCount={liveGames} />
        </div>
        <TodayHighlight
          className={styles.highlight}
          onClassName={styles.highlightOn}
          toolbarClassName={styles.toolbar}
          buttonClassName={styles.todayButton}
          toolbar={period && (
            <AutoSubmitSelect
              key={period.key}
              name="period"
              options={periodOptions}
              defaultValue={period.key}
              hiddenInputs={{ season, sample: isSample ? "scoreboard" : null }}
              className={styles.picker}
            />
          )}
        >
        {!period && <p className={`card ${styles.notice}`}>No matchups for this round yet.</p>}
        {sections.map(renderSection)}
        </TodayHighlight>
      </section>
    </div>
  );
}
