# Notification center

Builder: Claude. Plan check: Codex. Reviewer: qa-reviewer agent. Status: slice A (foundation) built on branch `notification-center` (2026-12-19); SQL applied to Supabase 2026-12-19 through the Supabase connection (table, server-only policy, public grants revoked); slices B and C still to build.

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

## Andrew's answers (2026-12-19)
1. Topic: the page creates a long random one per member (shown only to them), or they paste one they already use.
2. Urgent ignores quiet hours. Quiet hours follow each member's own local time zone (detected from their device, adjustable). Non-urgent notifications inside quiet hours are delivered silently (ntfy priority 1), not dropped.
3. Always-on alerts go to both members, each on their own topic, de-duplicated; `NTFY_TOPIC` stays as the fallback.
4. Page: `/admin/notifications`, listed in the main navigation bar for now.
5. Slice order as above.

## Slice A: what was built
`db/notification-preferences.sql`, `lib/notificationRules.mjs` (rules), `lib/notifyMember.js` (send to one member; `notify` takes an optional `topic`), `app/admin/notifications/` (page, actions, time zone field), a "Notifications" link in the nav, tests `tests/notificationRules.test.mjs`, `tests/notification-actions.test.mjs` and entries in the access test. Run `db/notification-preferences.sql` in the Supabase SQL editor before using the page.

## Slice B1: daily digest (built 2026-12-19, branch `digest`)
- `lib/digest.mjs` (pure: when it is due, the text), `lib/digestData.js` (roster games today, roster injuries, collector heartbeat), and a `digest` job in `scripts/collector.mjs`.
- Sent once a day per member at 8:00 AM in the member's own time zone, through their own topic, only if they have a topic and the Daily digest switch is on. Default priority quiet (low, no sound); sent silently inside quiet hours. A failed delivery is retried every 10 minutes and alerts once like any collector job.
- Last send per member is stored in `sync_log` as `digest_Andrew` and `digest_Sam`.
- Content: today's roster games with tip times in the member's time zone (`*` marks this week's starters), roster injuries, and whether the collector heartbeat is fresh.
- Needs the collector restarted on this code, and each member's topic created on the Notifications page.
- Open: a per-member digest time (fixed at 8:00 AM local for now).

## Slice B2: lineup reminder (built 2026-12-19)
- `lib/lineupReminder.mjs` (pure), `lib/reminderData.js`, and a `lineup-reminder` job in `scripts/collector.mjs`, checked every 10 minutes.
- From 8:00 AM ET until the 1:00 PM ET lock on a window's first day (`fantasy_weeks.start_date`), each member with a topic and the switch on gets one reminder per window if the A/S team lineup is missing or incomplete. Default priority urgent, so quiet hours do not hold it back. Once sent, it is recorded in `sync_log` as `lineup_reminder_<member>_<season>_<type>_<week>`.
- Windows where matchups are set and A/S is not in them are skipped. Windows with no matchups set yet still remind, with a note to ignore it if the team is not playing.
- Preview against the real data for Dec. 21, 2026: Round 4 (matchups not set) and Regular Week 1 (A/S playing) would each remind, 3 hours before the lock.

## Slice C: always-on alerts to both members (built 2026-12-19)
- `notifyAlways` in `lib/notifyMember.js` sends collector job failures and recoveries, ESPN rate-limit alerts and roster injury changes to the shared `NTFY_TOPIC` and to every member's own topic, once per topic. No switches and no quiet hours apply. If the preferences cannot be read, the shared topic still gets it.
- The shared topic stays in the list because the Supabase failover ("PC collector is down", "back online") posts to it directly from the database. Members should stay subscribed to it.
- "Collector started" and the new-assignment push still go only to the shared topic.
- Tests: `tests/notify-always.test.mjs` and the topic rule in `tests/notificationRules.test.mjs`.
