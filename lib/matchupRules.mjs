import { buildRegularSeasonMatchups } from "./regularSeasonSchedule.mjs";

/** The commissioner page always shows four matchup slots; empty slots mean unpaired teams. */
export const MATCHUP_SLOTS = 4;
const REGULAR_PAIRING_WEEKS = 14;

const toId = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : NaN;
};

/** Saved rows (one per team, both directions) as unique pairs, ordered by the lower team id. */
export function pairsFromRows(rows = []) {
  const seen = new Set();
  const pairs = [];
  for (const row of rows) {
    const a = Number(row.fantasy_team_id);
    const b = Number(row.opponent_fantasy_team_id);
    const pair = a < b ? [a, b] : [b, a];
    const key = pair.join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push(pair);
  }
  return pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

/** The window's rows as compact [team, opponent] pairs by team id: the version the save checks against. */
export function savedVersion(rows = []) {
  return rows.map((r) => [Number(r.fantasy_team_id), Number(r.opponent_fantasy_team_id)]).sort((x, y) => x[0] - y[0]);
}

/**
 * What the panel starts with: the saved pairings, otherwise the pairings the schedule expects.
 * Regular Weeks 1-14 come from the fixed schedule by team number (team id = team number).
 * Tournament, Week 15 and playoff expectations need results (Phase 2), so they start empty.
 */
export function expectedMatchups({ seasonType, week, rows = [], teamIds = [] }) {
  const saved = pairsFromRows(rows);
  if (saved.length) return { source: "saved", pairs: saved };
  if (seasonType === "regular" && week >= 1 && week <= REGULAR_PAIRING_WEEKS && teamIds.length === 8) {
    const numbers = [...teamIds].sort((a, b) => a - b);
    const rowsForWeek = buildRegularSeasonMatchups(numbers).filter((m) => m.week === week)
      .map((m) => ({ fantasy_team_id: m.team_code, opponent_fantasy_team_id: m.opponent_team_code }));
    return { source: "schedule", pairs: pairsFromRows(rowsForWeek) };
  }
  return { source: "none", pairs: [] };
}

/** Pairs as exactly four { a, b } slots, padded with empty ones. */
export function toSlots(pairs = []) {
  return Array.from({ length: MATCHUP_SLOTS }, (_, i) => ({ a: pairs[i]?.[0] ?? null, b: pairs[i]?.[1] ?? null }));
}

/**
 * Checks the four slots. A slot is either empty or two different known teams, and no team appears twice.
 * Returns { errors, pairs } where pairs holds only the complete slots.
 */
export function validatePairings(slots, teamIds, codeOf = new Map()) {
  const errors = [];
  const name = (id) => codeOf.get(id) ?? `Team ${id}`;
  const known = new Set(teamIds);
  if (!Array.isArray(slots) || slots.length > MATCHUP_SLOTS) return { errors: ["Send at most four matchups."], pairs: [] };
  const used = new Map();
  const pairs = [];
  slots.forEach((slot, index) => {
    const label = `Matchup ${index + 1}`;
    const a = toId(slot?.a);
    const b = toId(slot?.b);
    if (a === null && b === null) return;
    if (a === null || b === null) { errors.push(`${label}: pick both teams or clear it.`); return; }
    if (Number.isNaN(a) || Number.isNaN(b) || !known.has(a) || !known.has(b)) { errors.push(`${label}: unknown team.`); return; }
    if (a === b) { errors.push(`${label}: a team cannot play itself.`); return; }
    for (const id of [a, b]) {
      if (used.has(id)) errors.push(`${label}: ${name(id)} is already in matchup ${used.get(id)}.`);
      else used.set(id, index + 1);
    }
    pairs.push([a, b]);
  });
  return { errors, pairs: errors.length ? [] : pairs };
}

/**
 * Adds suggested pairings to the form without changing anything already there: a suggestion is placed in the first empty
 * slot only when neither of its teams is already paired. Returns the new slots.
 */
export function addSuggestedPairs(slots, suggested = []) {
  const next = slots.map((slot) => ({ ...slot }));
  const used = new Set(next.flatMap((slot) => [slot.a, slot.b]).filter(Boolean));
  for (const [a, b] of suggested) {
    if (!a || !b || a === b || used.has(a) || used.has(b)) continue;
    const empty = next.find((slot) => !slot.a && !slot.b);
    if (!empty) break;
    empty.a = a;
    empty.b = b;
    used.add(a);
    used.add(b);
  }
  return next;
}
