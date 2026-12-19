// Daily digest for the notification center (tasks/notification-center.md, slice B). Pure: no database, no network.
export const DIGEST_HOUR = 8; // local hour in the member's own time zone

const dayKey = (date, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const hourOf = (date, timeZone) => Number(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", hour: "2-digit" }).format(date));

/** Due once it is DIGEST_HOUR or later on the member's local day and none was sent that local day. */
export function digestDue(lastRunAt, now, timeZone, hour = DIGEST_HOUR) {
  if (hourOf(now, timeZone) < hour) return false;
  return !lastRunAt || dayKey(new Date(lastRunAt), timeZone) !== dayKey(now, timeZone);
}

const clock = (iso, timeZone) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/**
 * games: [{ player, starter, opponent, away, tip }]  injuries: [{ player, status, injury, starter }]
 * heartbeatAgeMinutes: number or null.  Returns { title, message }.
 */
export function buildDigest({ games = [], injuries = [], heartbeatAgeMinutes = null, timeZone, now = new Date() }) {
  const lines = [];
  const sortedGames = [...games].sort((a, b) => String(a.tip).localeCompare(String(b.tip)) || a.player.localeCompare(b.player));
  if (sortedGames.length) {
    lines.push(`Games today (${sortedGames.length}):`);
    for (const game of sortedGames.slice(0, 12)) {
      lines.push(`${game.starter ? "* " : ""}${game.player} ${game.away ? "@" : "vs"} ${game.opponent}, ${clock(game.tip, timeZone)}`);
    }
    if (sortedGames.length > 12) lines.push(`...and ${sortedGames.length - 12} more`);
    lines.push("(* = in this week's starting five)");
  } else {
    lines.push("No roster games today.");
  }
  if (injuries.length) {
    lines.push("", `Injuries (${injuries.length}):`);
    for (const injury of [...injuries].sort((a, b) => Number(b.starter) - Number(a.starter) || a.player.localeCompare(b.player)).slice(0, 10)) {
      lines.push(`${injury.starter ? "* " : ""}${injury.player}: ${injury.status || "listed"}${injury.injury ? ` (${injury.injury})` : ""}`);
    }
  } else {
    lines.push("", "No roster injuries listed.");
  }
  lines.push("", heartbeatAgeMinutes === null ? "Collector: no heartbeat found." :
    heartbeatAgeMinutes > 15 ? `Collector: heartbeat is ${Math.round(heartbeatAgeMinutes)} min old. Check the 24/7 PC.` : "Collector: running.");
  const date = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(now);
  return { title: `Daily digest, ${date}`, message: lines.join("\n") };
}
