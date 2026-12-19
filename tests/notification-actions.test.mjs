import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { loadModule } = require("./helpers/commissioner-module.cjs");

function load(member, existingTopic = null) {
  const upserts = [];
  const sent = [];
  const redirects = [];
  const supabase = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existingTopic ? { ntfy_topic: existingTopic } : null, error: null }) }) }),
      upsert: async (rows, options) => { upserts.push({ rows, options }); return { error: null }; }
    })
  };
  const stubs = {
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: (to) => { redirects.push(to); throw new Error(`redirect:${to}`); } },
    "../../../lib/auth": { currentMember: async () => member },
    "../../../lib/supabase": { hasSupabase: true, supabase },
    "../../../lib/notifyMember": { notifyTest: async (name) => { sent.push(name); return { sent: true }; } }
  };
  return { actions: loadModule("app/admin/notifications/actions.js", stubs, {}, ["saveNotificationSettings", "createMyTopic", "sendTestNotification"]), upserts, sent, redirects };
}
const run = async (fn) => { try { await fn(); } catch (error) { return error.message; } return "no redirect"; };

test("saving writes only the signed-in member's row, even if the form names someone else", async () => {
  const { actions, upserts } = load("Sam");
  const form = new FormData();
  form.set("member_name", "Andrew");
  form.set("ntfy_topic", "ffi-0123456789abcdef0123456789abcdef");
  form.set("time_zone", "America/Chicago");
  assert.match(await run(() => actions.saveNotificationSettings(form)), /msg=saved/);
  assert.equal(upserts.length, 1);
  assert.equal(upserts[0].rows[0].member_name, "Sam");
  assert.equal(upserts[0].rows[0].time_zone, "America/Chicago");
});

test("a bad topic is refused and nothing is written", async () => {
  const { actions, upserts } = load("Andrew");
  const form = new FormData();
  form.set("ntfy_topic", "short");
  assert.match(await run(() => actions.saveNotificationSettings(form)), /msg=topic/);
  assert.equal(upserts.length, 0);
});

test("creating a topic never replaces an existing one", async () => {
  const { actions, upserts } = load("Andrew", "ffi-existingtopic0123456789abcdef");
  assert.match(await run(() => actions.createMyTopic()), /msg=topic_exists/);
  assert.equal(upserts.length, 0);
});

test("creating a first topic writes a long random one for the signed-in member", async () => {
  const { actions, upserts } = load("Sam");
  assert.match(await run(() => actions.createMyTopic()), /msg=topic_created/);
  assert.equal(upserts[0].rows[0].member_name, "Sam");
  assert.match(upserts[0].rows[0].ntfy_topic, /^ffi-[0-9a-f]{32}$/);
});

test("the test message goes to the member who pressed the button", async () => {
  const { actions, sent } = load("Sam");
  assert.match(await run(() => actions.sendTestNotification()), /msg=test_sent/);
  assert.deepEqual(sent, ["Sam"]);
});

test("signed-out visitors are sent to sign in and nothing is written or sent", async () => {
  const { actions, upserts, sent } = load(null);
  for (const name of ["saveNotificationSettings", "createMyTopic", "sendTestNotification"]) {
    assert.equal(await run(() => actions[name](new FormData())), "redirect:/login");
  }
  assert.equal(upserts.length + sent.length, 0);
});
