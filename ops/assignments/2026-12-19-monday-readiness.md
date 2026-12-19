# Monday readiness: pull, verify, and get ready for a restart

## Goal
Before Monday, Dec. 21 (the first lineup lock is 1:00 PM ET; the reminder window opens 8:00 AM ET), the 24/7 PC has all the new collector code on disk, checked, and Andrew only has to restart the collector. This assignment also covers the older `2026-12-19-prepare-digest.md` (still without a report): do its steps too and write a short `2026-12-19-prepare-digest.md` report that says "covered by the Monday readiness report" with the same facts.

## What is new since the PC last pulled
Daily digest, lineup reminder (8 AM to 1 PM ET on a window's first day), always-on alerts to both members (`notifyAlways`), the clone setup script, projections, access fixes (`proxy.js`), and the lock-checked team save on `/matchup`.

## Steps
1. `git pull --ff-only` in the main clone. Note the commit at `HEAD` (expect `61481997` or later).
2. Confirm these files exist: `lib/digest.mjs`, `lib/digestData.js`, `lib/lineupReminder.mjs`, `lib/reminderData.js`, `lib/notifyMember.js`, `lib/notificationRules.mjs`, `scripts/setup-collector-clone.ps1`.
3. `npm ci` only if `package.json` or `package-lock.json` changed since the last pull. Do not run `pip` unless `python/requirements.txt` changed.
4. `node --check scripts/collector.mjs`, then `npm test` (JavaScript tests only; database suites skip by themselves). Report the pass, fail and skipped counts. Do not start a second collector.
5. Read-only Supabase REST check (`.env.local` key, never printed): rows in `notification_preferences`, and for each member (`Andrew`, `Sam`) yes or no for "has a topic". Never print a topic. (Dev PC check on Dec. 19 saw no rows yet, so expect "no" until each member creates a topic on `/admin/notifications` and subscribes in the ntfy app.)
6. Read the `sync_log` row `collector_heartbeat`: how old is it? Also say whether `sync_log` has any `digest_*` or `lineup_reminder_*` rows.
7. Read-only: `Get-ScheduledTask "FFI Collector"` and its info (state, last run, last result, trigger, "run whether logged on or not", restart on failure). Report in two or three lines; change nothing.
8. Write the reports.

Under "Needs from the dev PC" say clearly:
- Andrew must restart the collector from an administrator PowerShell after the pull: `Stop-ScheduledTask "FFI Collector"; Start-ScheduledTask "FFI Collector"`. Until then the running collector has the old code in memory and sends no digest, no reminder and no member-topic alerts.
- Each member must create a topic on `/admin/notifications` and subscribe to it in ntfy before the restart matters.

## Done when
`2026-12-19-monday-readiness.md` and `2026-12-19-prepare-digest.md` are on `collector-ops` and give: the commit pulled, which files exist, syntax check and test counts, topic yes or no per member, heartbeat age, and the scheduled-task summary.

## Do not
Restart or stop the collector (it needs an administrator), edit app code, run SQL, print topics or keys, or put secrets in a report.
