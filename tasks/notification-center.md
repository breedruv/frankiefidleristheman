# Notification center

Builder: Claude. Plan check: Codex. Reviewer: qa-reviewer agent. Status: plan checked against the code (2026-12-19); waiting on Andrew's answers to the open questions below.

## Decisions (Andrew)
- Only the Andrew and Sam member accounts. Not for other league members yet (revisit when the site opens to everyone drafting and submitting rosters).
- A members-only settings page; preferences live in Supabase; the collector reads them before sending. No access through `/commissioner` PIN.
- Each person has their own ntfy topic, stored per person, never shown to signed-out visitors.
- Job-failure alerts and the heartbeat cannot be turned off.

## What the code does today (facts)
- `lib/notify.js` posts to ntfy with one topic from the `NTFY_TOPIC` environment variable. Used by `scripts/collector.mjs` for: job failures and recoveries, ESPN rate limits, roster injury changes, "Collector started", and the new assignment inbox.
- Members come from `lib/auth.js` `currentMember()` (`Andrew` or `Sam`). Server code reads and writes Supabase with the service role; tables that only the server touches use a `server_only` policy for `service_role` (pattern: `db/matchup-proposals.sql`). The new table follows it and the Server Actions enforce "own row only".
- Result freezing and member overrides live in `lib/matchupResults.mjs` and `app/admin/weeks/resultsActions.js` (slice A of `tasks/matchup-results.md`). The "result decided" and "needs review" triggers depend on that code, and on slices B and C for tournament and standings events.

## Categories (each can be switched on or off)
1. Lineup reminder: a missing lineup for the current window, the morning of the 1:00 PM ET lock.
2. Result needing review: a matchup frozen as "needs review", or tied through T2 (urgent).
3. Result decided: a matchup advances or finishes (normal).
4. Model run: a failure, or projections older than 36 hours. Waits for the ML handoff.
5. Daily digest: today's roster games, injuries, heartbeat.
Always on, not switchable: job failures and recoveries, ESPN rate limits, collector heartbeat, roster injury changes stay as they are today.

## Per-person settings
On/off per category, priority (urgent, normal, quiet), quiet hours, and a "send me a test" button.

## Slices (one at a time)
- **Slice A, foundation:** table `notification_preferences` (member name, ntfy topic, category settings, quiet hours; server-only policy), page `/admin/notifications` (member only), Server Actions (save, send test), and `lib/notifyMembers.mjs`: pure rules (is a category on, which priority, inside quiet hours) plus the send. Tests: rules, quiet hours, own-row-only access, signed-out refused (extend `tests/commissioner-authorization.test.mjs`).
- **Slice B, collector triggers, in this order:** daily digest, lineup reminder, then (when their sources exist) result needs review, result decided, model run. Each trigger reads preferences before sending.
- **Slice C:** route the always-on alerts (failures, heartbeat, injuries) through the same sender so both members get them; they ignore the switches.

## Success
- Changing a setting changes what the next send does for that person only.
- A test notification reaches only the person who pressed the button.
- Always-on alerts ignore the switches and quiet hours.
- Nothing shows another member's topic.

## Open questions for Andrew
1. Where does each person's ntfy topic come from? (a) the page generates a long random topic for each member and shows it only to them; they subscribe in the ntfy app; (b) each member pastes the topic they already use. Recommended: (a), with the option to paste an existing one so Andrew keeps his current topic.
2. Do urgent notifications ignore quiet hours? Recommended: yes. Quiet hours in Eastern time.
3. Who receives the always-on alerts (failures, heartbeat, injuries)? Recommended: both members, each on their own topic, de-duplicated if two members share a topic; the `NTFY_TOPIC` variable stays as the fallback.
4. Page location: `/admin/notifications`, linked from the Admin menu. Recommended: yes.
5. Order of slices as above, starting with the foundation and the daily digest. Recommended: yes.
