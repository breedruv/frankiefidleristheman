"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentMember } from "../../../lib/auth";
import { supabase, hasSupabase } from "../../../lib/supabase";

const SEASON_TYPES = new Set(["christmas", "regular", "playoffs"]);
const positive = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

function windowFrom(formData) {
  const season = positive(formData.get("season"));
  const seasonType = String(formData.get("season_type") || "");
  const week = positive(formData.get("week"));
  return season && week && SEASON_TYPES.has(seasonType) ? { season, seasonType, week } : null;
}

function done(message) {
  revalidatePath("/admin/weeks");
  redirect(`/admin/weeks?results_msg=${encodeURIComponent(message)}#results`);
}

const MESSAGES = {
  conflict: "Someone changed that result since you opened the page. Reload and try again.",
  unknown: "That matchup no longer exists.",
  invalid: "The winner must be one of the two teams.",
  not_pending: "That window is not waiting for confirmation.",
  changed: "The scores changed since you loaded the page. Review the updated numbers below, then confirm again."
};

/** Andrew or Sam only (never the commissioner PIN): set a winner, or clear an override when no winner is sent. */
export async function setResultOverride(formData) {
  const member = await currentMember();
  if (!member) redirect("/login");
  if (!hasSupabase) return done("Results storage is not configured.");
  const window = windowFrom(formData);
  const teamA = positive(formData.get("team_a"));
  const teamB = positive(formData.get("team_b"));
  const version = positive(formData.get("version"));
  const winnerText = String(formData.get("winner") || "");
  const winner = winnerText ? positive(winnerText) : null;
  if (!window || !teamA || !teamB || !version || (winnerText && !winner)) return done("Invalid request.");
  const { data, error } = await supabase.rpc("results_set_override", {
    p_season: window.season, p_season_type: window.seasonType, p_week: window.week,
    p_team_a: teamA, p_team_b: teamB, p_winner: winner, p_by: member, p_version: version
  });
  if (error || !data) return done("Could not save. Nothing was changed.");
  if (!data.ok) return done(MESSAGES[data.error] || "Could not save. Nothing was changed.");
  return done(winner ? "Winner set." : "Override cleared.");
}

/** Andrew or Sam only: freeze a window that ended before recording began, from today's data. */
export async function confirmResultsWindow(formData) {
  const member = await currentMember();
  if (!member) redirect("/login");
  if (!hasSupabase) return done("Results storage is not configured.");
  const window = windowFrom(formData);
  const snapshot = String(formData.get("snapshot") || "");
  if (!window || !/^[0-9a-f]{32}$/.test(snapshot)) return done("Invalid request.");
  const { data, error } = await supabase.rpc("results_confirm_window", {
    p_season: window.season, p_season_type: window.seasonType, p_week: window.week, p_by: member, p_snapshot: snapshot
  });
  if (error || !data) return done("Could not confirm. Nothing was changed.");
  if (!data.ok) return done(MESSAGES[data.error] || "Could not confirm. Nothing was changed.");
  return done("Window confirmed and frozen.");
}
