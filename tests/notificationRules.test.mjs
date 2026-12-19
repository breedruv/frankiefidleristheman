import test from "node:test";
import assert from "node:assert/strict";
import { decide, defaultSettings, normalizeSettings, inQuietHours, isValidTopic, generateTopic, settingsFromForm, CATEGORIES } from "../lib/notificationRules.mjs";

const topic = "ffi-0123456789abcdef0123456789abcdef";
const withTopic = (extra = {}) => ({ ...defaultSettings(), ntfy_topic: topic, ...extra });
// 2026-12-21 18:00Z is 1:00 PM EST; 04:00Z is 11:00 PM EST the day before.
const afternoon = new Date("2026-12-21T18:00:00Z");
const lateNight = new Date("2026-12-21T04:00:00Z");

test("generated topics are long and accepted; short or odd topics are not", () => {
  assert.ok(isValidTopic(generateTopic()));
  assert.notEqual(generateTopic(), generateTopic());
  assert.equal(isValidTopic("short"), false);
  assert.equal(isValidTopic("has spaces in it and is long enough"), false);
});

test("defaults cover every category and an invalid time zone falls back to Eastern", () => {
  assert.deepEqual(Object.keys(defaultSettings().categories), Object.keys(CATEGORIES));
  assert.equal(normalizeSettings({ time_zone: "Mars/Base" }).time_zone, "America/New_York");
  assert.equal(normalizeSettings({ ntfy_topic: "x" }).ntfy_topic, "");
});

test("quiet hours use the member's own time zone and may cross midnight", () => {
  const east = withTopic({ time_zone: "America/New_York" });
  const west = withTopic({ time_zone: "America/Los_Angeles" });
  assert.equal(inQuietHours(east, lateNight), true);   // 11:00 PM Eastern
  assert.equal(inQuietHours(east, afternoon), false);
});

test("a west-coast member is not quiet at 8 PM Pacific", () => {
  const west = withTopic({ time_zone: "America/Los_Angeles" });
  assert.equal(inQuietHours(west, lateNight), false);
});

test("equal start and end, or disabled, means never quiet", () => {
  assert.equal(inQuietHours(withTopic({ quiet_start: "08:00", quiet_end: "08:00" }), lateNight), false);
  assert.equal(inQuietHours(withTopic({ quiet_enabled: false }), lateNight), false);
});

test("off categories and a missing topic send nothing", () => {
  const off = withTopic();
  off.categories.result_decided.on = false;
  assert.equal(decide(off, "result_decided", afternoon).send, false);
  assert.equal(decide(defaultSettings(), "daily_digest", afternoon).send, false);
  assert.equal(decide(withTopic(), "unknown_category", afternoon).send, false);
});

test("urgent ignores quiet hours; others are delivered silently inside them", () => {
  assert.deepEqual(decide(withTopic(), "lineup_reminder", lateNight), { send: true, priority: 5, quiet: false });
  assert.deepEqual(decide(withTopic(), "result_decided", lateNight), { send: true, priority: 1, quiet: true });
  assert.deepEqual(decide(withTopic(), "result_decided", afternoon), { send: true, priority: 3, quiet: false });
  assert.deepEqual(decide(withTopic(), "daily_digest", afternoon), { send: true, priority: 2, quiet: false });
});

test("the form is parsed and cleaned", () => {
  const form = new FormData();
  form.set("ntfy_topic", `  ${topic} `);
  form.set("time_zone", "America/Chicago");
  form.set("quiet_enabled", "on");
  form.set("quiet_start", "23:30");
  form.set("quiet_end", "99:99");
  form.set("cat_lineup_reminder_on", "on");
  form.set("cat_lineup_reminder_priority", "normal");
  form.set("cat_daily_digest_priority", "bogus");
  const s = settingsFromForm(form);
  assert.equal(s.ntfy_topic, topic);
  assert.equal(s.time_zone, "America/Chicago");
  assert.equal(s.quiet_start, "23:30");
  assert.equal(s.quiet_end, "07:00");
  assert.deepEqual(s.categories.lineup_reminder, { on: true, priority: "normal" });
  assert.equal(s.categories.result_decided.on, false);
  assert.equal(s.categories.daily_digest.priority, "quiet");
});

import { alertTopics } from "../lib/notificationRules.mjs";

test("alert topics: shared topic plus each member's, once each, ignoring blanks", () => {
  const a = "ffi-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const b = "ffi-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  assert.deepEqual(alertTopics(a, [{ ntfy_topic: a }, { ntfy_topic: b }, { ntfy_topic: null }, { ntfy_topic: "  " }]), [a, b]);
  assert.deepEqual(alertTopics(undefined, [{ ntfy_topic: b }]), [b]);
  assert.deepEqual(alertTopics(a, []), [a]);
  assert.deepEqual(alertTopics("", []), []);
});
