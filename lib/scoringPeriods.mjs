// Scoring periods: the windows in `fantasy_weeks` that share the same start and end date are shown together
// (tasks/group-christmas-regular.md). In 2026 the Christmas rounds 4-7 overlap Regular Weeks 1-4. A period with one
// window looks exactly as that window did on its own.

// Regular first (Andrew, 2026-12-21), then Christmas, then playoffs.
const ORDER = ["regular", "christmas", "playoffs"];
const typeRank = (type) => {
  const index = ORDER.indexOf(type);
  return index === -1 ? ORDER.length : index;
};

/** Windows grouped by identical start and end date. Returns periods sorted by date, each { key, start_date, end_date, windows }. */
export function groupScoringPeriods(weeks = []) {
  const byDates = new Map();
  for (const week of weeks) {
    if (!week?.start_date || !week?.end_date) continue;
    const id = `${week.start_date}|${week.end_date}`;
    if (!byDates.has(id)) byDates.set(id, { key: week.start_date, start_date: week.start_date, end_date: week.end_date, windows: [] });
    byDates.get(id).windows.push(week);
  }
  const periods = [...byDates.values()].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date));
  for (const period of periods) {
    period.windows.sort((a, b) => typeRank(a.season_type) - typeRank(b.season_type) || Number(a.week) - Number(b.week));
  }
  return periods;
}

/** Short names that keep the dates visible on a phone: "Crose Round 4", "Week 1", "Playoffs - Semifinals". */
export function windowShortName(week) {
  return String(week?.label ?? "").replace("Jeff Crose Memorial - ", "Crose ").replace("Regular Season - ", "");
}

/** Section heading for a window: "Jeff Crose Memorial · Round 4", "Regular Season · Week 1". */
export const windowTitle = (week) => String(week?.label ?? "").replace(" - ", " · ");

/** Picker text for a period: "Week 1 + Crose Round 4". */
export const periodName = (period) => period.windows.map(windowShortName).join(" + ");

/** The period that holds a window (season_type and week), or null. */
export function periodOfWindow(periods, seasonType, week) {
  return periods.find((period) => period.windows.some((w) => w.season_type === seasonType && Number(w.week) === Number(week))) ?? null;
}

/** The period that starts on `key` (its start date), or null. */
export const periodByKey = (periods, key) => periods.find((period) => period.key === key) ?? null;

/**
 * Today's period (Eastern date `day`, YYYY-MM-DD); otherwise the next one to start; otherwise the last one.
 * Periods do not overlap each other, so at most one holds today.
 */
export function currentPeriod(periods, day) {
  return periods.find((period) => period.start_date <= day && period.end_date >= day)
    ?? periods.find((period) => period.start_date > day)
    ?? periods.at(-1)
    ?? null;
}

/**
 * Which period to show. Order: a `period` key, then an older `round`/`season_type`+`week` link (which also names the
 * competition so the page can open it), then today's period.
 * Returns { period, openType } where openType is the season_type an old link asked for, or null.
 */
export function resolvePeriod(periods, { periodKey = null, seasonType = null, week = null, day }) {
  const byKey = periodKey ? periodByKey(periods, periodKey) : null;
  if (byKey) return { period: byKey, openType: null };
  if (seasonType) {
    const linked = Number.isFinite(Number(week)) && week !== null && week !== ""
      ? periodOfWindow(periods, seasonType, week)
      : null;
    if (linked) return { period: linked, openType: seasonType };
    // A competition with no week: open the current period if it holds that competition, else its first one.
    const current = currentPeriod(periods, day);
    if (current?.windows.some((w) => w.season_type === seasonType)) return { period: current, openType: seasonType };
    const first = periods.find((period) => period.windows.some((w) => w.season_type === seasonType));
    if (first) return { period: first, openType: seasonType };
  }
  return { period: currentPeriod(periods, day), openType: null };
}

/** Teams with no pairing in a window's matchup rows, in team order. `teamIds` is every configured team. */
export function unpairedTeams(teamIds, pairs) {
  const playing = new Set(pairs.flat());
  return teamIds.filter((id) => !playing.has(id));
}
