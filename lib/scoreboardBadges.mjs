import { clinchedSide, overallWinners, starterSummary } from "./scoreboardFocus.mjs";

/**
 * Which teams show a W (their matchup is decided on the starters) and which show OW, for one scoring window.
 * A frozen window uses what was recorded (a member override counts, a later stat correction does not); any other
 * window is worked out from the lineups shown, with the same completeness rules as the recorder.
 *
 *   window:   { season_type, end_date }
 *   cards:    [[teamA, teamB], ...]
 *   lineups:  Map teamId -> lineup rows (getFantasyLineupDetails)
 *   today:    Eastern game day, YYYY-MM-DD
 *   teamCount: teams in the league (OW needs every team on the board)
 *   recorded: null, or { frozen, results: [{team_a, team_b, status, winner, override_winner}], scores: [{fantasy_team_id, overall_win}] }
 * Returns { winners: Set of team ids with a W, ow: Set of team ids with OW }.
 */
export function windowBadges({ window, cards, lineups, today, teamCount, recorded = null }) {
  const regular = window.season_type === "regular";
  if (recorded?.frozen) {
    const winners = new Set();
    for (const row of recorded.results || []) {
      if (row.override_winner) winners.add(row.override_winner);
      else if (row.status === "decided" && row.winner) winners.add(row.winner);
    }
    const ow = new Set(regular ? (recorded.scores || []).filter((s) => s.overall_win === true).map((s) => s.fantasy_team_id) : []);
    return { winners, ow };
  }
  const ended = Boolean(window.end_date) && window.end_date < today;
  const summaries = new Map(cards.flat().map((id) => [id, starterSummary(lineups.get(id) || [], { ended })]));
  const winners = new Set();
  for (const [left, right] of cards) {
    const side = clinchedSide(summaries.get(left), summaries.get(right));
    if (side) winners.add(side === "a" ? left : right);
  }
  // OW counts only in the regular season, and only when every team is on the board (all eight play each window).
  const ow = regular && summaries.size === teamCount ? overallWinners(summaries) : new Set();
  return { winners, ow };
}
