import test from "node:test";
import assert from "node:assert/strict";
import { assignmentsFromListing, newAssignments, inboxMessage } from "../lib/opsInbox.mjs";

test("lists only markdown assignments, sorted, without the README", () => {
  const out = "ops/assignments/README.md\nops/assignments/2026-12-20-b.md\nops/assignments/2026-12-19-a.md\nops/reports/x.md\nops/assignments/notes.txt\n";
  assert.deepEqual(assignmentsFromListing(out), ["2026-12-19-a.md", "2026-12-20-b.md"]);
});

test("empty or missing output gives no assignments", () => {
  assert.deepEqual(assignmentsFromListing(""), []);
  assert.deepEqual(assignmentsFromListing(null), []);
});

test("only unseen assignments are new; a missing state file means all are new", () => {
  assert.deepEqual(newAssignments(["a.md", "b.md"], ["a.md"]), ["b.md"]);
  assert.deepEqual(newAssignments(["a.md", "b.md"], null), ["a.md", "b.md"]);
  assert.deepEqual(newAssignments(["a.md"], ["a.md"]), []);
});

test("message names the assignments and what to do", () => {
  assert.match(inboxMessage(["a.md"]), /1 new: a\.md.*git pull/);
  assert.match(inboxMessage(["1","2","3","4","5","6"].map((n) => `${n}.md`)), /6 new: .*\.\.\./);
});
