const EASTERN = "America/New_York";

// ESPN stores a tip time ("12/1 - 9:00 PM EST"), "Final", or live text such as "2:52 - 2nd" or "Halftime".
export function gameState(status) {
  const text = String(status || "").trim().toLowerCase();
  if (text.includes("final")) return "final";
  if (text.includes("cancel") || text.includes("postpone")) return "off";
  if (!text || text === "tbd" || text === "scheduled" || /^\d{1,2}\/\d{1,2} - /.test(text)) return "upcoming";
  return "live";
}

function tipLabel(row) {
  const day = row.game_date
    ? new Intl.DateTimeFormat("en-US", { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" })
        .format(new Date(`${row.game_date}T12:00:00Z`)).replace(",", "")
    : "";
  if (String(row.status || "").toUpperCase() === "TBD" || !row.game_datetime) return [day, "TBD"].filter(Boolean).join(" ");
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: EASTERN })
    .format(new Date(row.game_datetime))
    .replace(":00", "")
    .replace(/\s/g, "");
  return `${day} ${time}`.trim();
}

// What one lineup slot shows: the college matchup, the game's time or state, and the player's points.
// `today` (YYYY-MM-DD, Eastern) marks a slot whose counting game is on that day.
export function formatSlot(row = {}, today = null) {
  if (!row.player_id) return { state: "empty", matchup: "", status: "No player", points: "—", today: false };
  if (!row.opponent_abbr) return { state: "empty", matchup: row.team_abbr || "", status: "No game", points: "—", today: false };
  const state = gameState(row.status);
  const matchup = [row.team_abbr, row.is_home === false ? "@" : "vs", row.opponent_abbr].filter(Boolean).join(" ");
  const hasPoints = row.points !== null && row.points !== undefined;
  const satOut = state === "final" && hasPoints && row.played === false;
  const status = {
    final: satOut ? "Final · DNP" : "Final",
    live: `Live · ${row.status}`,
    off: String(row.status),
    upcoming: tipLabel(row)
  }[state];
  return { state, matchup, status, points: hasPoints ? String(row.points) : "—", today: Boolean(today && row.game_date === today) };
}

const hasGame = (row) => Boolean(row?.player_id && row.opponent_abbr);
const isLive = (row) => hasGame(row) && gameState(row.status) === "live";

// Completion mirrors the recorder's slot states (db/matchup-results.sql `fantasy_slot_states`): a slot is done only when its
// game is final WITH a box score, or, once the window has ended, when it has no game or the game is off (a completed zero).
// An empty slot is always review; a saved game that says Final without a box score waits while the window is open and
// is review once it has ended.
// `has_box` (set by the Scoreboard from player_games) says the final box score exists; points alone can be live-feed points.
const hasBox = (row) => (row.has_box ?? (row.points !== null && row.points !== undefined)) === true;
const slotDone = (row, ended) => {
  if (!row?.player_id) return false;
  if (!row.opponent_abbr) return ended;
  const state = gameState(row.status);
  if (state === "final") return hasBox(row);
  if (state === "off") return ended;
  return false;
};
const slotReview = (row, ended) => !row?.player_id || (ended && Boolean(row.opponent_abbr) && gameState(row.status) === "final" && !hasBox(row));

// League rule: the weekly score is the starting five; the average divides by starters who have played.
// `left` counts starters whose game has not finished (upcoming or live). `live` is true when any of the
// seven lineup players, tiebreakers included, is in a live game. `complete` is every starter done and `ready` is five saved
// starters with none in review; `ended` says the scoring window is over (a starter with no game is then a finished zero).
export function starterSummary(rows = [], { ended = false } = {}) {
  const starters = rows.filter((row) => ["C", "F1", "F2", "G1", "G2"].includes(row.slot));
  const total = starters.reduce((sum, row) => sum + Number(row.points || 0), 0);
  const played = starters.filter((row) => row.played).length;
  const left = starters.filter((row) => hasGame(row) && ["upcoming", "live"].includes(gameState(row.status))).length;
  // `playing` is starters in a live game now; `toPlay` is starters whose game has not tipped (left = playing + toPlay).
  const playing = starters.filter(isLive).length;
  // Tiebreakers (T1, T2): saved, their points, whether their game is done and whether they are in review.
  const tiebreaker = (slot) => {
    const row = rows.find((r) => r.slot === slot);
    return { present: Boolean(row?.player_id), points: Number(row?.points || 0), done: slotDone(row, ended), review: slotReview(row, ended) };
  };
  return {
    t1: tiebreaker("T1"), t2: tiebreaker("T2"), total, played, average: played ? total / played : null, left, playing, toPlay: left - playing,
    live: rows.some(isLive), ready: starters.length === 5 && !starters.some((row) => slotReview(row, ended)),
    complete: starters.length === 5 && starters.every((row) => slotDone(row, ended))
  };
}

// Distinct live games among the lineup players shown on the scoreboard (not every live game in the country).
export function liveGameCount(lineups = []) {
  const games = new Set();
  for (const rows of lineups) {
    for (const row of rows) {
      if (isLive(row)) games.add(`${row.game_date}|${[row.team_abbr, row.opponent_abbr].sort().join("-")}`);
    }
  }
  return games.size;
}

// The starters winner ("a" or "b"): both sides finished with different totals, or the early decision below.
// Early decision (AGENTS.md): a side with no starter left cannot gain points, so a leader with players still to play
// has clinched. Needs five saved starters on both sides; equal points keep waiting. Returns "a", "b" or null.
export function clinchedSide(a, b) {
  if (!a.ready || !b.ready) return null;
  if (a.complete && b.complete) return a.total === b.total ? null : a.total > b.total ? "a" : "b";
  if (a.complete && !b.complete && b.total > a.total) return "b";
  if (b.complete && !a.complete && a.total > b.total) return "a";
  return null;
}

// Overall Win (AGENTS.md): the highest starting-five score among all teams that window. Teams tied for it go to T1, then
// T2, like a normal game; teams still tied after T2 share it. `summaries` is a Map of team id to starterSummary.
// Nothing is assigned until every team has five saved starters, none in review and all done, and a tie waits until
// each tied team's needed tiebreaker is saved, finished and not in review. No minimum score (an all-zero week still has one).
export function overallWinners(summaries) {
  const all = [...summaries];
  if (!all.length || !all.every(([, s]) => s.ready && s.complete)) return new Set();
  const best = Math.max(...all.map(([, s]) => s.total));
  let group = all.filter(([, s]) => s.total === best);
  for (const part of ["t1", "t2"]) {
    if (group.length === 1) break;
    if (!group.every(([, s]) => s[part]?.present && s[part].done && !s[part].review)) return new Set(); // undecided
    const top = Math.max(...group.map(([, s]) => s[part].points));
    group = group.filter(([, s]) => s[part].points === top);
  }
  return new Set(group.map(([id]) => id));
}
