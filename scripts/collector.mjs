// 24/7 PC collector: live stats, nightly final-stats backstop, schedule refresh, Rotowire injuries,
// a heartbeat the Supabase failover watches, and ntfy alerts. Setup: docs/collector.md.
//   node scripts/collector.mjs [--all-games] [--once]
import dotenv from "dotenv";
import os from "node:os";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

dotenv.config({ path: ".env.local" });
const { supabase } = await import("../lib/supabase.js");
const { refreshLiveStats, pendingGamesToday } = await import("../lib/liveStats.js");
const { runInjuryCheck, rosterTipsToday } = await import("../lib/injuryCheck.js");
const { notify } = await import("../lib/notify.js");
const { easternGameDay } = await import("../lib/liveScoring.mjs");
const { dailyJobDue, injuryCheckDue, liveWindowOpen } = await import("../lib/collectorSchedule.mjs");
const { MEMBERS } = await import("../lib/notificationRules.mjs");
const { loadSettings, notifyMember, notifyAlways } = await import("../lib/notifyMember.js");
const { digestDue, buildDigest } = await import("../lib/digest.mjs");
const { loadDigestData } = await import("../lib/digestData.js");
const { reminderOpen, buildReminder } = await import("../lib/lineupReminder.mjs");
const { windowsStartingToday, ourWindow } = await import("../lib/reminderData.js");
const { assignmentsFromListing, newAssignments, inboxMessage } = await import("../lib/opsInbox.mjs");

const MINUTE = 60 * 1000;
const LIVE_INTERVAL_MS = 5 * MINUTE;
const HEARTBEAT_MS = 5 * MINUTE;
const INBOX_MS = 15 * MINUTE;
const DIGEST_CHECK_MS = 10 * MINUTE;
const REMINDER_CHECK_MS = 10 * MINUTE;
const RETRY_MS = 30 * MINUTE;
const TIPS_CACHE_MS = 15 * MINUTE;
const STATS_HOUR = 4; // ET; late West Coast games are final by then
const SCHEDULE_HOUR = 5;
const INJURY_HOUR = 10;

const args = process.argv.slice(2);
const allGames = args.includes("--all-games") || process.env.COLLECTOR_ALL_GAMES === "true";
const once = args.includes("--once");
const python = process.env.PYTHON || "python";
const state = { lastReminderCheck: 0, lastDigestCheck: 0, lastInbox: 0, lastLive: 0, lastHeartbeat: 0, failing: new Set(), retryAt: new Map(), alerted: new Set(), tips: { at: 0, value: [] } };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(ms, 0)));
const log = (message) => console.log(`${new Date().toLocaleString()} ${message}`);

async function lastRun(runType) {
  const { data, error } = await supabase.from("sync_log").select("last_run_at").eq("run_type", runType).maybeSingle();
  if (error) throw new Error(`sync_log ${runType}: ${error.message}`);
  return data?.last_run_at || null;
}

// Alerts on a job's first failure and on recovery, not on every tick.
async function track(job, fn) {
  try {
    const result = await fn();
    if (state.failing.delete(job)) await notifyAlways(`${job} recovered`, `The ${job} job is working again.`, { tags: ["white_check_mark"] });
    return result ?? true;
  } catch (error) {
    log(`${job} failed: ${error.message}`);
    if (!state.failing.has(job)) {
      state.failing.add(job);
      const manual = job === "injuries" ? " Track injuries manually until it recovers." : "";
      await notifyAlways(`${job} failed`, `${error.message.slice(0, 300)}${manual}`, { priority: 4, tags: ["warning"] });
    }
    return null;
  }
}

async function alertOncePerDay(key, title, message, now) {
  const dayKey = `${easternGameDay(now).iso}:${key}`;
  if (state.alerted.has(dayKey)) return;
  state.alerted.add(dayKey);
  await notifyAlways(title, message, { priority: 4, tags: ["rotating_light"] });
}

function runPython(jobArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ["python/espn_ingest.py", ...jobArgs, "--use-supabase"], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const keep = (chunk) => { output = (output + chunk).slice(-2000); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", reject);
    child.on("close", (code) => {
      const tail = output.trim().split("\n").slice(-3).join(" | ");
      if (code === 0) {
        log(`python ${jobArgs[0]}: ${tail}`);
        resolve(true);
      } else reject(new Error(`python ${jobArgs[0]} exited ${code}: ${tail}`));
    });
  });
}

async function heartbeat(now) {
  if (now.getTime() - state.lastHeartbeat < HEARTBEAT_MS) return;
  const details = JSON.stringify({ host: os.hostname(), all_games: allGames, failing: [...state.failing] });
  const { error } = await supabase.from("sync_log").upsert({ run_type: "collector_heartbeat", last_run_at: now.toISOString(), details }, { onConflict: "run_type" });
  if (error) throw new Error(`heartbeat: ${error.message}`);
  state.lastHeartbeat = now.getTime();
}

async function live(now) {
  if (now.getTime() - state.lastLive < LIVE_INTERVAL_MS) return;
  if (!liveWindowOpen(await pendingGamesToday({ now, allGames }), now)) return;
  state.lastLive = now.getTime();
  const r = await refreshLiveStats({ now, source: "pc", allGames });
  if (!r.refreshed) return log("live: skipped, another refresh ran within the last minute");
  log(`live: espn=${r.espn_requests} relevant=${r.relevant_games} live=${r.live_games} finalized=${r.finalized_games} ` +
    `live_rows=${r.live_rows} final_rows=${r.final_rows}${r.errors.length ? ` errors: ${r.errors.slice(0, 3).join(" | ")}` : ""}`);
  if (r.summary_blocked) await alertOncePerDay("summary", "ESPN rate limit", `Game summaries returned ${r.summary_blocked}. Live stats paused until the next run.`, now);
  if (r.scoreboard_error) await alertOncePerDay("scoreboard", "ESPN scoreboard failing", `${r.scoreboard_error.slice(0, 200)} (using schedule fallback).`, now);
}

async function daily(job, hour, now, fn) {
  if ((state.retryAt.get(job) || 0) > now.getTime()) return;
  if (!dailyJobDue(await lastRun(job), now, hour)) return;
  if (!(await track(job, fn))) state.retryAt.set(job, now.getTime() + RETRY_MS);
}

function sinceIso(now, days) {
  const day = new Date(`${easternGameDay(now).iso}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}

async function injuries(now) {
  if ((state.retryAt.get("injuries") || 0) > now.getTime()) return;
  if (now.getTime() - state.tips.at > TIPS_CACHE_MS) state.tips = { at: now.getTime(), value: await rosterTipsToday(now) };
  const last = await lastRun("injuries");
  if (!dailyJobDue(last, now, INJURY_HOUR) && !injuryCheckDue(last, now, state.tips.value)) return;
  const result = await track("injuries", () => runInjuryCheck({ now }));
  if (!result) return state.retryAt.set("injuries", now.getTime() + RETRY_MS);
  log(`injuries: pool=${result.pool} watched=${result.watched} roster=${result.roster} rotowire=${result.feed_rows} listed=${result.listed} changes=${result.changes.length}`);
  for (const change of result.changes) {
    const who = `${change.starter ? "STARTER " : ""}${change.name || change.player_id}`;
    const what = change.type === "cleared" ? `no longer listed (was ${change.status})`
      : `${change.status}${change.injury ? ` (${change.injury})` : ""}${change.type === "changed" ? `, was ${change.from}` : ""}`;
    await notifyAlways(`Injury: ${who}`, what, { priority: change.starter && change.type !== "cleared" ? 5 : 3, tags: ["ambulance"] });
  }
}

// Daily digest: once a day per member at 8 AM in their own time zone, through their own topic and settings.
async function dailyDigest(now) {
  if (now.getTime() - state.lastDigestCheck < DIGEST_CHECK_MS) return;
  state.lastDigestCheck = now.getTime();
  let data = null; // the roster data is the same for both members: load it once, only if someone is due
  for (const member of MEMBERS) {
    const settings = await loadSettings(member);
    if (!settings.ntfy_topic || !settings.categories.daily_digest.on) continue;
    const job = `digest_${member}`;
    if (!digestDue(await lastRun(job), now, settings.time_zone)) continue;
    data ||= await loadDigestData(now);
    const { title, message } = buildDigest({ ...data, timeZone: settings.time_zone, now });
    const result = await notifyMember(member, "daily_digest", title, message, { tags: ["newspaper"], now });
    if (!result.sent) throw new Error(`daily digest for ${member} was not delivered`);
    const { error } = await supabase.from("sync_log").upsert({ run_type: job, last_run_at: now.toISOString(), details: JSON.stringify({ quiet: Boolean(result.quiet) }) }, { onConflict: "run_type" });
    if (error) throw new Error(`sync_log ${job}: ${error.message}`);
    log(`digest sent to ${member}`);
  }
}

// Lineup reminder: from 8 AM ET until the 1 PM ET lock on a window's first day, tell each member (once per window)
// if the A/S team lineup is missing or incomplete. Urgent by default, so quiet hours do not hold it back.
async function lineupReminder(now) {
  if (now.getTime() - state.lastReminderCheck < REMINDER_CHECK_MS) return;
  state.lastReminderCheck = now.getTime();
  for (const window of await windowsStartingToday(now)) {
    if (!reminderOpen(window.start_date, now)) continue;
    const reminder = buildReminder({ label: window.label, week: window.week, startDate: window.start_date, ...(await ourWindow(window)) }, now);
    if (!reminder) continue; // lineup is complete
    for (const member of MEMBERS) {
      const settings = await loadSettings(member);
      if (!settings.ntfy_topic || !settings.categories.lineup_reminder.on) continue;
      const job = `lineup_reminder_${member}_${window.season}_${window.season_type}_${window.week}`;
      if (await lastRun(job)) continue;
      const result = await notifyMember(member, "lineup_reminder", reminder.title, reminder.message, { tags: ["alarm_clock"], now });
      if (!result.sent) throw new Error(`lineup reminder for ${member} was not delivered`);
      const { error } = await supabase.from("sync_log").upsert({ run_type: job, last_run_at: now.toISOString(), details: "{}" }, { onConflict: "run_type" });
      if (error) throw new Error(`sync_log ${job}: ${error.message}`);
      log(`lineup reminder sent to ${member} for ${window.label}`);
    }
  }
}

// Assignments from the dev PC: fetch origin/main (never merges or changes files) and push a ntfy
// message when ops/assignments/ has a file we have not announced yet. Skipped when this folder is not a git clone.
const execFileAsync = promisify(execFile);
const INBOX_STATE = "logs/ops-seen.json";
async function opsInbox(now) {
  if (now.getTime() - state.lastInbox < INBOX_MS) return;
  state.lastInbox = now.getTime();
  if (!existsSync(".git")) return;
  await execFileAsync("git", ["fetch", "--quiet", "origin", "main"], { timeout: 60000 });
  const { stdout } = await execFileAsync("git", ["ls-tree", "-r", "--name-only", "origin/main", "ops/assignments/"], { timeout: 30000 });
  const listed = assignmentsFromListing(stdout);
  const seen = existsSync(INBOX_STATE) ? JSON.parse(readFileSync(INBOX_STATE, "utf8")) : null;
  const fresh = newAssignments(listed, seen);
  if (!fresh.length) return;
  await notify("New assignment for the 24/7 PC", inboxMessage(fresh), { priority: 3, tags: ["inbox_tray"] });
  mkdirSync("logs", { recursive: true });
  writeFileSync(INBOX_STATE, JSON.stringify([...new Set([...(seen || []), ...listed])], null, 1));
}

log(`Collector started on ${os.hostname()} (${allGames ? "all scheduled games" : "lineup games"}).`);
if (!once) await notify("Collector started", `${os.hostname()} · ${allGames ? "all games" : "lineup games"}`, { priority: 2 });
do {
  const now = new Date();
  await track("heartbeat", () => heartbeat(now));
  await track("live", () => live(now));
  await track("ops-inbox", () => opsInbox(now));
  await track("digest", () => dailyDigest(now));
  await track("lineup-reminder", () => lineupReminder(now));
  await daily("stats", STATS_HOUR, now, () => runPython(["stats", "--since", sinceIso(now, 3)]));
  // Shot maps for games finalized by live scoring (the stats backstop skips games that already have box scores).
  await daily("shots", STATS_HOUR, now, () => runPython(["shots", "--since", sinceIso(now, 3)]));
  await daily("schedule", SCHEDULE_HOUR, now, () => runPython(["schedule"]));
  await track("injuries-schedule", () => injuries(now));
  if (!once) await sleep(MINUTE - (Date.now() - now.getTime()));
} while (!once);
