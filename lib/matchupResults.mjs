import { decideMatchup } from "./matchupDecision.mjs";

export const PARTS = ["starters", "t1", "t2"];
const PART_LABEL = { starters: "starters", t1: "T1", t2: "T2" };

/**
 * One matchup's decision from part states (final, waiting or review). Mirrors fantasy_decide_matchup in
 * db/matchup-results.sql (parity-tested). With no review state it agrees with decideMatchup.
 * Side: { team, starters: { points, state }, t1: {...}, t2: {...} }.
 */
export function decideFromParts(a, b) {
  for (const part of PARTS) {
    if (a[part]?.state === "review" || b[part]?.state === "review") {
      return { status: "review", review_reason: `Missing or stale ${part} data` };
    }
    const x = Number(a[part]?.points);
    const y = Number(b[part]?.points);
    // Early decision (starters only): a side with no starter left to play cannot gain points, so an opponent already
    // ahead of it has clinched the matchup even with players still to play. Equal points keep waiting.
    if (part === "starters" && (a[part]?.state === "final") !== (b[part]?.state === "final")) {
      const [done, open] = a[part]?.state === "final" ? [a, b] : [b, a];
      if (Number(open[part].points) > Number(done[part].points)) return { status: "decided", decided_by: part, winner: open.team };
    }
    if (a[part]?.state !== "final" || b[part]?.state !== "final") return { status: "waiting", waiting_for: part };
    if (x !== y) return { status: "decided", decided_by: part, winner: x > y ? a.team : b.team };
  }
  return { status: "review", review_reason: "Tied through T2" };
}

/** The same sides in decideMatchup's shape, for checking the two agree when nothing needs review. */
export function asDecideMatchupInput(a, b) {
  const side = (s) => ({
    teamId: s.team,
    ...Object.fromEntries(PARTS.map((p) => [p, { points: s[p].points, complete: s[p].state === "final" }]))
  });
  return { home: side(a), away: side(b) };
}
export { decideMatchup };

/** The result that counts: a member override wins over the computed one. */
export function effectiveResult(row) {
  if (row.override_winner) return { status: "decided", winner: row.override_winner, decidedBy: "manual" };
  if (row.status === "decided") return { status: "decided", winner: row.winner, decidedBy: row.decided_by };
  return { status: row.status, winner: null, decidedBy: null };
}

/** Plain-language status for the results list. */
export function describeResult(row, codeOf = new Map()) {
  const name = (id) => codeOf.get(id) ?? `Team ${id}`;
  const result = effectiveResult(row);
  if (result.status === "decided") {
    const how = result.decidedBy === "manual" ? `set by ${row.override_by || "a member"}` : `on ${PART_LABEL[result.decidedBy]}`;
    return `${name(result.winner)} wins (${how})`;
  }
  if (result.status === "waiting") return `Waiting on ${PART_LABEL[row.waiting_for] || "results"}`;
  return `Needs review: ${row.review_reason || "check this matchup"}`;
}

/** 6:00 AM Eastern on the day after the window's end date, as the database computes it. */
export function freezeLabel(endDate) {
  const next = new Date(Date.parse(`${endDate}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const [, month, day] = next.split("-");
  return `${Number(month)}/${Number(day)} 6:00 AM ET`;
}
