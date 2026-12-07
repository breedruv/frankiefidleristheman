"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { commissionerAccess, endCommissionerSession, startCommissionerSession } from "../../lib/commissionerAuth";
import { FANTASY_SEASON, loadRosterSheet, loadWindow } from "../../lib/commissionerData";
import { validateLineup } from "../../lib/lineupRules.mjs";
import { validatePairings } from "../../lib/matchupRules.mjs";
import { supabase, hasSupabase } from "../../lib/supabase";

const SEASON_TYPES = new Set(["christmas", "regular", "playoffs"]);

export async function enterPin(formData) {
  if (!(await startCommissionerSession(formData.get("pin")))) redirect("/commissioner?pin=wrong");
  redirect("/commissioner");
}

export async function leaveCommissioner() {
  await endCommissionerSession();
  redirect("/commissioner");
}

function windowKey(seasonType, week) {
  const number = Number(week);
  return SEASON_TYPES.has(seasonType) && Number.isInteger(number) && number > 0 ? { seasonType, week: number } : null;
}

function refresh() {
  revalidatePath("/commissioner");
  revalidatePath("/scoreboard");
  revalidatePath("/");
}

/** Locks the whole window for good (the proxy lets this POST through; this check is the real gate). */
export async function lockWindow({ seasonType, week }) {
  if (!(await commissionerAccess()) || !hasSupabase) return { error: "Not allowed." };
  const key = windowKey(seasonType, week);
  const data = key && await loadWindow(key.seasonType, key.week);
  if (!data) return { error: "Unknown scoring window." };
  const { error } = await supabase.rpc("commissioner_lock_window", {
    p_season: FANTASY_SEASON, p_season_type: key.seasonType, p_week: key.week, p_reason: "manual"
  });
  if (error) return { error: "Could not lock the week." };
  refresh();
  return { ok: true };
}

/** Saves one team's lineup. Everything is re-derived on the server; the browser only names players and games. */
export async function saveTeamLineup({ seasonType, week, teamId, version, entries }) {
  if (!(await commissionerAccess()) || !hasSupabase) return { error: "Not allowed." };
  const key = windowKey(seasonType, week);
  const data = key && await loadWindow(key.seasonType, key.week);
  if (!data) return { error: "Unknown scoring window." };
  if (data.locked) return { error: "This week is locked.", locked: true };
  const team = data.teams.find((t) => t.teamId === Number(teamId));
  if (!team || !Array.isArray(entries)) return { error: "Unknown team." };

  // A saved game that left the schedule is never silently turned into "first game played".
  const unresolved = team.slots.filter((s) => s.staleGame && !entries.some((e) => e?.slot === s.slot && e?.confirmStale === true));
  if (unresolved.length) return { error: `${unresolved.map((s) => s.slot).join(", ")}: the saved game is no longer in this week's schedule. Pick a game number or choose first game.` };

  const players = new Map(team.roster.map((p) => [p.playerId, p]));
  const checked = validateLineup(entries.map((e) => ({ slot: e?.slot, playerId: e?.playerId, gm: e?.gm })), {
    rosterIds: new Set(players.keys()), players, games: data.games
  });
  if (checked.errors.length) return { error: checked.errors.join("; "), errors: checked.errors };

  // The database re-checks the lock under the window lock with the real clock and saved lineups only.
  const { data: result, error } = await supabase.rpc("commissioner_save_lineup", {
    p_season: FANTASY_SEASON, p_season_type: key.seasonType, p_week: key.week, p_team: team.teamId,
    p_lineup: checked.lineup, p_expected_version: typeof version === "string" && version ? version : null
  });
  if (error || !result) return { error: "Could not save. Nothing was changed." };
  if (!result.ok) {
    return result.error === "conflict"
      ? { error: "Someone saved this lineup since you opened it. Reload the page to see it.", conflict: true }
      : { error: "This week is locked.", locked: true };
  }
  refresh();
  return { ok: true, version: result.version };
}

const isVersion = (value) => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.length === 2 && row.every((n) => Number.isInteger(n) && n > 0));

/**
 * Replaces the window's matchups (up to four; empty slots leave teams unpaired). Members and PIN holders
 * may do this until the window locks. `version` is the saved rows the page loaded; a change since is a conflict.
 */
export async function saveMatchups({ seasonType, week, slots, version }) {
  if (!(await commissionerAccess()) || !hasSupabase) return { error: "Not allowed." };
  const key = windowKey(seasonType, week);
  const data = key && await loadWindow(key.seasonType, key.week);
  if (!data) return { error: "Unknown scoring window." };
  if (data.locked) return { error: "This week is locked.", locked: true };
  if (!isVersion(version)) return { error: "Reload the page and try again." };
  const checked = validatePairings(slots, data.teams.map((t) => t.teamId), new Map(data.teams.map((t) => [t.teamId, t.code])));
  if (checked.errors.length) return { error: checked.errors.join(" "), errors: checked.errors };

  const { data: result, error } = await supabase.rpc("commissioner_save_matchups", {
    p_season: FANTASY_SEASON, p_season_type: key.seasonType, p_week: key.week, p_pairs: checked.pairs, p_expected: version
  });
  if (error || !result) return { error: "Could not save the matchups. Nothing was changed." };
  if (!result.ok) {
    if (result.error === "conflict") return { error: "Someone changed these matchups since you opened the page. Reload to see them.", conflict: true };
    if (result.error === "locked") return { error: "This week is locked.", locked: true };
    return { error: "Unknown scoring window." };
  }
  refresh();
  return { ok: true };
}

/** Rosters (with trades) for the workbook's Rosters sheet download. Read-only. */
export async function getRosterSheet() {
  if (!(await commissionerAccess()) || !hasSupabase) return { error: "Not allowed." };
  try { return { teams: await loadRosterSheet() }; } catch { return { error: "Could not load the rosters." }; }
}
