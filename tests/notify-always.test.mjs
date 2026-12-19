import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { loadModule } = require("./helpers/commissioner-module.cjs");
const SHARED = "ffi-shared0000000000000000000000";
const ANDREW = "ffi-andrew0000000000000000000000";
const SAM = "ffi-sam000000000000000000000000";

function load({ rows, dbError = false, throwOnRead = false, env = { NTFY_TOPIC: SHARED } }) {
  const calls = [];
  const supabase = { from: () => ({ select: async () => { if (throwOnRead) throw new Error("db down"); return dbError ? { data: null, error: { message: "x" } } : { data: rows, error: null }; } }) };
  const stubs = {
    "./supabase.js": { supabase, hasSupabase: true },
    "./notify.js": { notify: async (title, message, options) => { calls.push({ title, message, options }); return true; } }
  };
  return { module: loadModule("lib/notifyMember.js", stubs, env, ["notifyAlways"]), calls };
}

test("an always-on alert goes to the shared topic and each member's topic, once each", async () => {
  const { module, calls } = load({ rows: [{ ntfy_topic: ANDREW }, { ntfy_topic: SAM }] });
  assert.equal(await module.notifyAlways("Job failed", "details", { priority: 4 }), true);
  assert.deepEqual(calls.map((c) => c.options.topic).sort(), [ANDREW, SAM, SHARED].sort());
  assert.ok(calls.every((c) => c.options.priority === 4 && c.title === "Job failed"));
});

test("a member who uses the shared topic is not messaged twice", async () => {
  const { module, calls } = load({ rows: [{ ntfy_topic: SHARED }, { ntfy_topic: SAM }] });
  await module.notifyAlways("x", "y");
  assert.deepEqual(calls.map((c) => c.options.topic).sort(), [SAM, SHARED].sort());
});

test("if preferences cannot be read the shared topic still gets the alert", async () => {
  for (const scenario of [{ rows: [], dbError: true }, { rows: [], throwOnRead: true }]) {
    const { module, calls } = load(scenario);
    assert.equal(await module.notifyAlways("x", "y"), true);
    assert.deepEqual(calls.map((c) => c.options.topic), [SHARED]);
  }
});

test("with no topics anywhere it falls back to notify, which logs that none is set", async () => {
  const { module, calls } = load({ rows: [], env: {} });
  await module.notifyAlways("x", "y", { priority: 3 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.topic, undefined);
});
