"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { commissionerAccess, endCommissionerSession, startCommissionerSession } from "../../lib/commissionerAuth";
import { FANTASY_SEASON, loadWindow } from "../../lib/commissionerData";
import { validateLineup } from "../../lib/lineupRules.mjs";
import { firstTipOff } from "../../lib/windowLock.mjs";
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
  if (data.locked) {
    if (!data.lock.reason || data.lock.reason === "tip-off") {
      await supabase.rpc("commissioner_lock_window", { p_season: FANTASY_SEASON, p_season_type: key.seasonType, p_week: key.week, p_reason: "tip-off" });
    }
    return { error: "This week is locked.", locked: true };
  }
  const team = data.teams.find((t) => t.teamId === Number(teamId));
  if (!team || !Array.isArray(entries)) return { error: "Unknown team." };

  const players = new Map(team.roster.map((p) => [p.playerId, p]));
  const checked = validateLineup(entries.map((e) => ({ slot: e?.slot, playerId: e?.playerId, gm: e?.gm })), {
    rosterIds: new Set(players.keys()), players, games: data.games
  });
  if (checked.errors.length) return { error: checked.errors.join("; "), errors: checked.errors };

  // Cutoff counts this lineup too, so an early game picked now locks the week.
  const mine = firstTipOff([checked.lineup], new Map(team.roster.map((p) => [p.playerId, p.collegeTeamId])), data.games);
  const cutoff = [data.cutoff, mine].filter(Boolean).sort()[0] ?? null;
  const { data: result, error } = await supabase.rpc("commissioner_save_lineup", {
    p_season: FANTASY_SEASON, p_season_type: key.seasonType, p_week: key.week, p_team: team.teamId,
    p_lineup: checked.lineup, p_expected_version: typeof version === "string" && version ? version : null, p_cutoff: cutoff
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
