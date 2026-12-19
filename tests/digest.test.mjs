import test from "node:test";
import assert from "node:assert/strict";
import { digestDue, buildDigest } from "../lib/digest.mjs";

const ET = "America/New_York";
const PT = "America/Los_Angeles";

test("not due before 8 AM local, due after, and only once per local day", () => {
  const sevenET = new Date("2026-12-21T12:00:00Z");   // 7:00 AM Eastern
  const nineET = new Date("2026-12-21T14:00:00Z");    // 9:00 AM Eastern
  assert.equal(digestDue(null, sevenET, ET), false);
  assert.equal(digestDue(null, nineET, ET), true);
  assert.equal(digestDue("2026-12-21T13:05:00Z", nineET, ET), false);   // already sent this local day
  assert.equal(digestDue("2026-12-20T13:05:00Z", nineET, ET), true);    // sent yesterday
});

test("the local day follows the member's own time zone", () => {
  const now = new Date("2026-12-21T16:30:00Z"); // 8:30 AM Pacific, 11:30 AM Eastern
  assert.equal(digestDue(null, now, PT), true);
  assert.equal(digestDue("2026-12-21T16:05:00Z", now, PT), false);
  // 3:30 AM Pacific is before 8 AM local: not due yet.
  assert.equal(digestDue(null, new Date("2026-12-21T11:30:00Z"), PT), false);
});

test("a send just before local midnight does not block the next morning", () => {
  const nextMorning = new Date("2026-12-22T14:00:00Z");
  assert.equal(digestDue("2026-12-22T04:30:00Z", nextMorning, ET), true);  // sent 11:30 PM Eastern on the 21st
});

test("digest lists games with local tip times, marks starters and reports injuries and the collector", () => {
  const { title, message } = buildDigest({
    games: [
      { player: "Zed Late", starter: false, opponent: "Duke", away: true, tip: "2026-12-22T02:00:00Z" },
      { player: "Al Early", starter: true, opponent: "Kansas", away: false, tip: "2026-12-21T23:00:00Z" }
    ],
    injuries: [{ player: "Bo Hurt", status: "Out", injury: "Ankle", starter: true }],
    heartbeatAgeMinutes: 3, timeZone: PT, now: new Date("2026-12-21T16:30:00Z")
  });
  assert.equal(title, "Daily digest, Mon, Dec 21");
  const lines = message.split("\n");
  assert.equal(lines[0], "Games today (2):");
  assert.equal(lines[1], "* Al Early vs Kansas, 3:00 PM");
  assert.equal(lines[2], "Zed Late @ Duke, 6:00 PM");
  assert.match(message, /\* Bo Hurt: Out \(Ankle\)/);
  assert.match(message, /Collector: running\./);
});

test("quiet days and a stale collector are stated plainly", () => {
  const { message } = buildDigest({ games: [], injuries: [], heartbeatAgeMinutes: 42, timeZone: ET, now: new Date("2026-12-21T14:00:00Z") });
  assert.match(message, /^No roster games today\./);
  assert.match(message, /No roster injuries listed\./);
  assert.match(message, /heartbeat is 42 min old/);
  assert.match(buildDigest({ timeZone: ET }).message, /no heartbeat found/);
});

test("a long game list is capped", () => {
  const games = Array.from({ length: 15 }, (_, i) => ({ player: `P${String(i).padStart(2, "0")}`, starter: false, opponent: "X", away: false, tip: `2026-12-21T2${i % 4}:00:00Z` }));
  const { message } = buildDigest({ games, timeZone: ET });
  assert.match(message, /\.\.\.and 3 more/);
  assert.ok(message.length < 1200);
});
