// Pure rules for the notification center (tasks/notification-center.md). No database, no network.
import { randomBytes } from "node:crypto";

export const DEFAULT_TIME_ZONE = "America/New_York";
export const MEMBERS = ["Andrew", "Sam"];
export const PRIORITIES = { urgent: 5, normal: 3, quiet: 2 };
const QUIET_HOURS_PRIORITY = 1; // ntfy "min": delivered silently, so nothing is lost

// Categories a member can switch. Failure, heartbeat and injury alerts are always on and are not listed here.
export const CATEGORIES = {
  lineup_reminder: { label: "Lineup reminder", detail: "A missing lineup, the morning of the 1:00 PM ET lock.", on: true, priority: "urgent" },
  result_review: { label: "Result needs review", detail: "A matchup frozen as needs review, or tied through T2.", on: true, priority: "urgent" },
  result_decided: { label: "Result decided", detail: "A matchup advances or finishes.", on: true, priority: "normal" },
  model_run: { label: "Model run", detail: "A failed model run, or projections older than 36 hours.", on: true, priority: "normal" },
  daily_digest: { label: "Daily digest", detail: "Today's roster games, injuries and the collector heartbeat.", on: true, priority: "quiet" }
};

export function isValidTimeZone(value) {
  if (typeof value !== "string" || !value || value.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }); return true; } catch { return false; }
}

export const isClockTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));

/** ntfy topics are readable by anyone who knows them: require a long, unguessable one. */
export const isValidTopic = (value) => /^[A-Za-z0-9_-]{16,64}$/.test(String(value || ""));

export const generateTopic = () => `ffi-${randomBytes(16).toString("hex")}`;

export function defaultSettings() {
  return {
    ntfy_topic: "",
    time_zone: DEFAULT_TIME_ZONE,
    quiet_enabled: true,
    quiet_start: "22:00",
    quiet_end: "07:00",
    categories: Object.fromEntries(Object.entries(CATEGORIES).map(([key, c]) => [key, { on: c.on, priority: c.priority }]))
  };
}

/** Turns a stored row or form values into safe settings; anything invalid falls back to the default. */
export function normalizeSettings(input = {}) {
  const base = defaultSettings();
  const categories = {};
  for (const [key, fallback] of Object.entries(base.categories)) {
    const given = input.categories?.[key] || {};
    categories[key] = {
      on: typeof given.on === "boolean" ? given.on : fallback.on,
      priority: Object.hasOwn(PRIORITIES, given.priority) ? given.priority : fallback.priority
    };
  }
  return {
    ntfy_topic: isValidTopic(input.ntfy_topic) ? input.ntfy_topic : "",
    time_zone: isValidTimeZone(input.time_zone) ? input.time_zone : base.time_zone,
    quiet_enabled: typeof input.quiet_enabled === "boolean" ? input.quiet_enabled : base.quiet_enabled,
    quiet_start: isClockTime(input.quiet_start) ? input.quiet_start : base.quiet_start,
    quiet_end: isClockTime(input.quiet_end) ? input.quiet_end : base.quiet_end,
    categories
  };
}

/** Minutes after midnight in the member's own time zone. */
export function localMinutes(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  return get("hour") * 60 + get("minute");
}

const toMinutes = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

/** Quiet hours may cross midnight (22:00 to 07:00). Equal start and end means no quiet window. */
export function inQuietHours(settings, now = new Date()) {
  if (!settings.quiet_enabled) return false;
  const start = toMinutes(settings.quiet_start);
  const end = toMinutes(settings.quiet_end);
  if (start === end) return false;
  const minutes = localMinutes(now, settings.time_zone);
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/**
 * What to do with a switchable notification: { send, priority, quiet }.
 * Off: not sent. Urgent: always sent at full priority. Others inside quiet hours: sent silently (ntfy priority 1).
 */
export function decide(rawSettings, category, now = new Date()) {
  const settings = normalizeSettings(rawSettings);
  const choice = settings.categories[category];
  if (!choice || !choice.on || !settings.ntfy_topic) return { send: false, priority: 0, quiet: false };
  if (choice.priority === "urgent") return { send: true, priority: PRIORITIES.urgent, quiet: false };
  if (inQuietHours(settings, now)) return { send: true, priority: QUIET_HOURS_PRIORITY, quiet: true };
  return { send: true, priority: PRIORITIES[choice.priority], quiet: false };
}

/** Reads the settings form. Checkboxes send "on" when ticked. */
export function settingsFromForm(formData) {
  const categories = {};
  for (const key of Object.keys(CATEGORIES)) {
    categories[key] = { on: formData.get(`cat_${key}_on`) === "on", priority: String(formData.get(`cat_${key}_priority`) || "") };
  }
  return normalizeSettings({
    ntfy_topic: String(formData.get("ntfy_topic") || "").trim(),
    time_zone: String(formData.get("time_zone") || "").trim(),
    quiet_enabled: formData.get("quiet_enabled") === "on",
    quiet_start: String(formData.get("quiet_start") || ""),
    quiet_end: String(formData.get("quiet_end") || ""),
    categories
  });
}

/**
 * Topics for alerts that cannot be switched off (failures, rate limits, injuries): the shared fallback topic plus every
 * member's own topic, each once. The shared topic stays because the Supabase failover posts to it too.
 */
export function alertTopics(sharedTopic, memberRows = []) {
  const topics = [sharedTopic, ...memberRows.map((row) => row?.ntfy_topic)].filter((topic) => typeof topic === "string" && topic.trim());
  return [...new Set(topics.map((topic) => topic.trim()))];
}
