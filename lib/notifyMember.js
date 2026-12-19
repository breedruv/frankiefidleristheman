// Sends a notification to one member through their own ntfy topic, honoring their settings
// (tasks/notification-center.md). Server and collector use; never import in browser code.
import { supabase, hasSupabase } from "./supabase.js";
import { notify } from "./notify.js";
import { decide, normalizeSettings } from "./notificationRules.mjs";

export async function loadSettings(memberName) {
  if (!hasSupabase || !supabase) return normalizeSettings({});
  const { data, error } = await supabase.from("notification_preferences").select("*").eq("member_name", memberName).maybeSingle();
  if (error) throw new Error(`notification_preferences: ${error.message}`);
  return normalizeSettings(data || {});
}

/** Switchable category: respects on/off, priority and quiet hours. Returns what happened. */
export async function notifyMember(memberName, category, title, message, { tags = [], now = new Date() } = {}) {
  const settings = await loadSettings(memberName);
  const choice = decide(settings, category, now);
  if (!choice.send) return { sent: false, reason: "off or no topic" };
  const ok = await notify(title, message, { priority: choice.priority, tags, topic: settings.ntfy_topic });
  return { sent: ok, quiet: choice.quiet };
}

/** The member's own test message: ignores switches and quiet hours so it always shows whether the topic works. */
export async function notifyTest(memberName) {
  const settings = await loadSettings(memberName);
  if (!settings.ntfy_topic) return { sent: false, reason: "no topic" };
  const ok = await notify("Test notification", `Hello ${memberName}: your Fantasy College Basketball notifications work.`, { priority: 3, tags: ["white_check_mark"], topic: settings.ntfy_topic });
  return { sent: ok };
}
