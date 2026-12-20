import {
  getFantasyWeekOptions,
  getFantasyMatchups,
  getFantasyTeams,
  getFantasyLineupDetails
} from "../../lib/queries";
import AutoSubmitSelect from "../components/AutoSubmitSelect";
import LiveRefresh from "../components/LiveRefresh";
import TodayHighlight from "../components/TodayHighlight";
import { sampleScoreboard } from "../../lib/sampleScoreboard.mjs";
import { clinchedSide, formatSlot, liveGameCount, overallWinners, starterSummary } from "../../lib/scoreboardFocus.mjs";
import { chooseCurrentMatchup } from "../../lib/currentMatchup.mjs";
import { easternGameDay } from "../../lib/liveScoring.mjs";
import { DRAFT_SEASON } from "../../lib/draftRules.mjs";
import styles from "./Scoreboard.module.css";

export const dynamic = "force-dynamic";

const PHASES = ["christmas", "regular", "playoffs"];
const SLOTS = ["C", "F1", "F2", "G1", "G2", "T1", "T2"];

const formatDay = (value) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
  .format(new Date(`${value}T12:00:00Z`));

const playerName = (row) => row?.last_name?.trim() || row?.first_name?.trim() || "—";

export default async function ScoreboardPage({ searchParams }) {
  const params = await searchParams;
  const isSample = process.env.NODE_ENV !== "production" && params?.sample === "scoreboard";
  const sample = isSample ? sampleScoreboard() : null;
  const season = Number(params?.season) || DRAFT_SEASON;
  // The picker sends "phase:week"; older links send season_type and week.
  const [roundPhase, roundWeek] = typeof params?.round === "string" ? params.round.split(":") : [];
  const requestedPhase = roundPhase || (typeof params?.season_type === "string" ? params.season_type : null);
  const requestedWeek = Number(roundWeek || params?.week);

  const weeks = isSample
    ? [sample.week]
    : (await Promise.all(PHASES.map((phase) => getFantasyWeekOptions(season, phase)))).flat();
  // Without a chosen phase or week, open the window being played now (or the next one).
  const current = isSample ? sample.week : chooseCurrentMatchup({ weeks, phase: requestedPhase });
  const seasonType = requestedPhase || current?.season_type || "regular";
  const selectedWeek =
    weeks.find((week) => week.season_type === seasonType && Number(week.week) === requestedWeek) ||
    weeks.find((week) => week.season_type === seasonType && Number(week.week) === Number(current?.week)) ||
    weeks.find((week) => week.season_type === seasonType) ||
    null;
  const weekNumber = selectedWeek ? Number(selectedWeek.week) : null;

  const [matchups, teams] = isSample
    ? [sample.matchups, sample.teams]
    : await Promise.all([getFantasyMatchups(season, seasonType), getFantasyTeams()]);
  const teamName = new Map(teams.map((team) => [team.fantasy_team_id, team.short_code || team.name]));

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
      await getFantasyLineupDetails({ season, seasonType, week: weekNumber, teamId })
    ])
  ));
  const openGame = Number(params?.game);
  // The ET game day runs until 4am, so a late game stays "today" past midnight. The sample is fixed on Nov. 22.
  const today = isSample ? "2026-11-22" : easternGameDay(new Date()).iso;
  const liveGames = liveGameCount([...lineups.values()]);

  // OW counts only in the regular season, and only when every team is on the board (all eight play each window).
  const cardTeams = cards.flat();
  const owTeams = seasonType === "regular" && cardTeams.length === teams.length
    ? overallWinners(new Map(cardTeams.map((id) => [id, starterSummary(lineups.get(id) || [])])))
    : new Set();

  const roundOptions = weeks.map((week) => ({
    value: `${week.season_type}:${week.week}`,
    // Short names keep the dates visible on a phone.
    label: `${week.label.replace("Jeff Crose Memorial - ", "Crose ").replace("Regular Season - ", "")} · ${formatDay(week.start_date)} – ${formatDay(week.end_date)}`
  }));

  const renderPlayer = (row, slot, side) => (
    <div className={`${styles.player} ${side} ${slot.today && slot.state === "upcoming" ? styles.today : ""}`}>
      <strong>{playerName(row)}</strong>
      <b>{slot.points}</b>
      <span className={styles.matchupLine}>{slot.matchup}</span>
      <span className={`${styles.statusLine} ${styles[slot.state] || ""}`}>{slot.status}</span>
    </div>
  );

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
          toolbar={selectedWeek && (
            <AutoSubmitSelect
              key={`${seasonType}:${weekNumber}`}
              name="round"
              options={roundOptions}
              defaultValue={`${seasonType}:${weekNumber}`}
              hiddenInputs={{ season, sample: isSample ? "scoreboard" : null }}
              className={styles.picker}
            />
          )}
        >
        {cards.length === 0 && <p className={`card ${styles.notice}`}>No matchups for this round yet.</p>}
        {cards.map(([left, right], index) => {
          const sides = [left, right].map((teamId) => {
            const rows = lineups.get(teamId) || [];
            return { id: teamId, name: teamName.get(teamId) ?? `Team ${teamId}`, bySlot: new Map(rows.map((row) => [row.slot, row])), ...starterSummary(rows) };
          });
          const [a, b] = sides;
          const clinched = clinchedSide(a, b);
          const average = (side) => `${side.average === null ? "—" : side.average.toFixed(1)} avg`;
          const remaining = (side) => `${side.playing} playing · ${side.toPlay} to play`;
          const teamLabel = (side, key) => (
            <span className={styles.team}>
              <strong>
                {side.live && <span className={styles.liveDot} role="img" aria-label="Has a player live" title="Live" />}
                {side.name}
              </strong>
              <small>{average(side)}</small>
              <small>{remaining(side)}</small>
            </span>
          );
          const score = (side, other, key) => (
            <span className={styles.scoreCell}>
              <span className={`${styles.score} ${side.total > other.total ? styles.leading : ""}`}>{side.total}</span>
              <span className={styles.badges}>
                {/* OW replaces W: a team with the week's Overall Win shows only that. */}
                {owTeams.has(side.id)
                  ? <abbr className={styles.badge} title="Overall Win">OW</abbr>
                  : clinched === key && <abbr className={styles.badge} title="Win">W</abbr>}
              </span>
            </span>
          );
          return (
            <details className={styles.matchup} key={`${seasonType}-${weekNumber}-${left}-${right}`} open={openGame === index + 1 || undefined}>
              <summary className={styles.summary}>
                {teamLabel(a, "a")}
                {score(a, b, "a")}
                <span className={styles.chevron} aria-hidden="true">▼</span>
                {score(b, a, "b")}
                {teamLabel(b, "b")}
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
        })}
        </TodayHighlight>
      </section>
    </div>
  );
}
