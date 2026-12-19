import { currentMember } from "../../../lib/auth";
import { supabase, hasSupabase } from "../../../lib/supabase";
import { CATEGORIES, normalizeSettings } from "../../../lib/notificationRules.mjs";
import { createMyTopic, saveNotificationSettings, sendTestNotification } from "./actions";
import TimeZoneField from "./TimeZoneField";

export const dynamic = "force-dynamic";

const MESSAGES = {
  saved: ["ok", "Notification settings saved."],
  topic_created: ["ok", "Your topic was created. Subscribe to it in the ntfy app, then press Send me a test."],
  test_sent: ["ok", "Test sent. It should arrive on the phone subscribed to your topic."],
  test_failed: ["bad", "The test could not be delivered. Check the topic and try again."],
  test_no_topic: ["bad", "Create or paste your topic first."],
  topic: ["bad", "Not saved: a topic is 16 to 64 letters, numbers, dashes or underscores."],
  topic_exists: ["bad", "You already have a topic, so it was not replaced."],
  db: ["bad", "The database is not connected."],
  error: ["bad", "Not saved: the database rejected the settings."]
};

export default async function NotificationsPage({ searchParams }) {
  const member = await currentMember();
  if (!member) {
    return <div className="page"><section className="section"><p>Sign in to manage your notifications.</p></section></div>;
  }
  const params = await searchParams;
  let row = null;
  if (hasSupabase && supabase) {
    const { data } = await supabase.from("notification_preferences").select("*").eq("member_name", member).maybeSingle();
    row = data;
  }
  const settings = normalizeSettings(row || {});
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const message = MESSAGES[params?.msg];

  return (
    <div className="page">
      <section className="section">
        <div className="section-title">
          <h2>Notifications</h2>
          <span className="section-subtitle">{member}'s settings. Only you can see or change them.</span>
        </div>
        {message ? <p className={message[0] === "ok" ? "lineup-success lineup-status" : "lineup-locked lineup-status"} role="status">{message[1]}</p> : null}

        <div className="card">
          <h3>Your phone</h3>
          {settings.ntfy_topic ? (
            <p className="section-subtitle">Subscribe to this topic in the ntfy app. Anyone who knows it can read your notifications, so keep it private. <strong>{settings.ntfy_topic}</strong></p>
          ) : (
            <form action={createMyTopic}>
              <p className="section-subtitle">You have no topic yet. Create a private one, or paste the one you already use below.</p>
              <button className="solid-pill" type="submit">Create my topic</button>
            </form>
          )}
          <form action={sendTestNotification}><button className="ghost-pill" type="submit" disabled={!settings.ntfy_topic}>Send me a test</button></form>
        </div>

        <form className="card lineup-form" action={saveNotificationSettings}>
          <h3>What to send</h3>
          <label className="lineup-field">
            <span>Topic</span>
            <input name="ntfy_topic" defaultValue={settings.ntfy_topic} placeholder="Paste an existing topic or create one above" autoComplete="off" />
          </label>
          {Object.entries(CATEGORIES).map(([key, category]) => (
            <label className="lineup-field" key={key}>
              <span>
                <input type="checkbox" name={`cat_${key}_on`} defaultChecked={settings.categories[key].on} /> {category.label}
                <small className="section-subtitle"> {category.detail}</small>
              </span>
              <select name={`cat_${key}_priority`} defaultValue={settings.categories[key].priority}>
                <option value="urgent">Urgent (sound, ignores quiet hours)</option>
                <option value="normal">Normal</option>
                <option value="quiet">Quiet</option>
              </select>
            </label>
          ))}
          <h3>Quiet hours</h3>
          <label className="lineup-field">
            <span><input type="checkbox" name="quiet_enabled" defaultChecked={settings.quiet_enabled} /> Deliver non-urgent notifications silently</span>
            <span>
              <input type="time" name="quiet_start" defaultValue={settings.quiet_start} required /> to <input type="time" name="quiet_end" defaultValue={settings.quiet_end} required />
            </span>
          </label>
          <label className="lineup-field">
            <span>Your time zone</span>
            <TimeZoneField saved={row?.time_zone || ""} zones={zones} />
          </label>
          <p className="section-subtitle">Always on, no switch: collector failures and recoveries, ESPN rate limits, the heartbeat and roster injury changes.</p>
          <div><button className="solid-pill" type="submit">Save notification settings</button></div>
        </form>
      </section>
    </div>
  );
}
