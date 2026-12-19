// Assignments for the 24/7 PC live as files in ops/assignments/ on main (docs/collector.md, "Assignments and reports").
// Pure helpers for the collector's inbox check.
export const ASSIGNMENT_DIR = "ops/assignments/";

/** Assignment file names from `git ls-tree -r --name-only` output (markdown files only, README ignored). */
export function assignmentsFromListing(output) {
  return String(output || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(ASSIGNMENT_DIR) && line.endsWith(".md") && !/README\.md$/i.test(line))
    .map((line) => line.slice(ASSIGNMENT_DIR.length))
    .sort();
}

/** Assignments not yet announced. `seen` is an array of names, or null when the state file does not exist yet. */
export function newAssignments(listed, seen) {
  const known = new Set(seen || []);
  return listed.filter((name) => !known.has(name));
}

export function inboxMessage(names) {
  const shown = names.slice(0, 5).join(", ");
  return `${names.length} new: ${shown}${names.length > 5 ? ", ..." : ""}. Run git pull, then read ops/assignments/.`;
}
