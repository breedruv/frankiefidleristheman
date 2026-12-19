"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentMember } from "../../../lib/auth";
import { supabase, hasSupabase } from "../../../lib/supabase";
import { notifyTest } from "../../../lib/notifyMember";
import { generateTopic, settingsFromForm } from "../../../lib/notificationRules.mjs";

const back = (message) => redirect(`/admin/notifications?msg=${encodeURIComponent(message)}`);

// Every action acts only on the signed-in member's own row. The member comes from the session, never from the form.
export async function saveNotificationSettings(formData) {
  const member = await currentMember();
  if (!member) return redirect("/login");
  if (!hasSupabase || !supabase) return back("db");
  const settings = settingsFromForm(formData);
  const submittedTopic = String(formData.get("ntfy_topic") || "").trim();
  if (submittedTopic && !settings.ntfy_topic) return back("topic");
  const { error } = await supabase.from("notification_preferences").upsert([{
    member_name: member,
    ntfy_topic: settings.ntfy_topic || null,
    time_zone: settings.time_zone,
    quiet_enabled: settings.quiet_enabled,
    quiet_start: settings.quiet_start,
    quiet_end: settings.quiet_end,
    categories: settings.categories,
    updated_at: new Date().toISOString()
  }], { onConflict: "member_name" });
  if (error) return back("error");
  revalidatePath("/admin/notifications");
  return back("saved");
}

export async function createMyTopic() {
  const member = await currentMember();
  if (!member) return redirect("/login");
  if (!hasSupabase || !supabase) return back("db");
  const { data: existing } = await supabase.from("notification_preferences").select("ntfy_topic").eq("member_name", member).maybeSingle();
  if (existing?.ntfy_topic) return back("topic_exists"); // never replace a topic the phone is already subscribed to
  const { error } = await supabase.from("notification_preferences").upsert([{ member_name: member, ntfy_topic: generateTopic(), updated_at: new Date().toISOString() }], { onConflict: "member_name" });
  if (error) return back("error");
  revalidatePath("/admin/notifications");
  return back("topic_created");
}

export async function sendTestNotification() {
  const member = await currentMember();
  if (!member) return redirect("/login");
  if (!hasSupabase || !supabase) return back("db");
  const result = await notifyTest(member);
  if (result.reason === "no topic") return back("test_no_topic");
  return back(result.sent ? "test_sent" : "test_failed");
}
