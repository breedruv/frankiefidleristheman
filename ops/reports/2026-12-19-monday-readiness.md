# Report: Monday readiness

## Status
Done (updated 9:20 AM ET: the collector now runs the new code; see "Needs from the dev PC"). Originally partial. The new code is on disk and checked, but **the collector is still running the old code**. The restart at 8:46 AM ET today did not take. The old `node` process from Dec 19 kept running and still holds `logs\collector.log` open. The new wrapper can't write to the log, so it never starts its own `node`. Andrew needs to end one process from an admin PowerShell (below).

## What was done
1. `git pull --ff-only` in the main clone: already up to date at **`c6e1514`**, which includes `61481997`. The session that pushed the projections change had pulled `main` at about 8:30 AM ET.
2. Checked the seven files the assignment lists.
3. Compared `package.json`, `package-lock.json` and `python/requirements.txt` with `873281e`, the collector's last pull. None changed, so no `npm ci` or pip.
4. `node --check scripts/collector.mjs`, then `npm test`.
5. Read-only Supabase REST: `notification_preferences` and `sync_log`. No topics or keys printed.
6. Read-only: the "FFI Collector" scheduled task, the log, and the `node` processes visible from a non-admin shell.

## Results
- **Commit on disk:** `c6e1514` (feat: combine projections with the overnight ML run).
- **Files:** all present: `lib/digest.mjs`, `lib/digestData.js`, `lib/lineupReminder.mjs`, `lib/reminderData.js`, `lib/notifyMember.js`, `lib/notificationRules.mjs`, `scripts/setup-collector-clone.ps1`.
- **Syntax check:** passed (exit 0).
- **Tests:** 287 total, 283 passed, 0 failed, 4 skipped (database suites).
- **Topics:** `notification_preferences` has 0 rows. Andrew: no. Sam: no.
- **Heartbeat:** 8:48:28 AM ET, 0.2 minutes old at 8:48 AM ET, on `FIC-JAX-L01`, no failing jobs. It comes from the old collector process.
- **`digest_*` / `lineup_reminder_*` rows in `sync_log`:** none.
- **Scheduled task:** state Running. Last start 12/21 8:46:46 AM, result 267009 ("currently running"), boot trigger, S4U ("run whether logged on or not"), restart up to 999 times every minute, no time limit.
- **Why the restart did not take:**
  - `logs\collector.log` was last written at 8:09:29 AM ET, the hourly injury check.
  - The last "starting collector" line in the log is from **12/19 11:36 AM**. A restart at 8:46 AM would have written one right away.
  - Opening the log for append fails with "being used by another process".
  - Only one `node` process exists, PID 16048. It runs in the task's session, so this shell can't see its start time.
  - So: `Stop-ScheduledTask` ended the old `cmd` wrapper but left its `node` running, which is the known orphan problem from Nov 30. The new wrapper loops every 60 seconds without starting `node`.
- **Jobs on the old code are still running:** heartbeat, injuries hourly (5 to 8 AM: roster 18, 0 changes), and today's 4 AM and 5 AM runs.

## Needs from the dev PC
- **Resolved (update, 9:20 AM ET):** Andrew ended the old `node` from an admin PowerShell. The looping wrapper logged "starting collector" at 9:19:27 AM and "Collector started on FIC-JAX-L01 (lineup games)" at 9:19:28 AM ET, now on `c6e1514` (new `node` PID 11504). A fresh heartbeat came from the new process at 9:19:28 AM ET with no failing jobs, and the log has no errors or exits. Original request, for the record:
- ~~**Andrew, from an administrator PowerShell:** `Stop-Process -Id 16048 -Force`. That's the old collector `node`. The task's wrapper is already looping, so within about a minute it starts a fresh `node` on `c6e1514`. Check that `logs\collector.log` gets a new "starting collector" / "Collector started" line, and that the heartbeat stays fresh. If PID 16048 is gone or different by then, run `Get-Process node` as admin and stop only the one that started on 12/19.~~
- ~~Until then, the running collector has the old code in memory: no digest, no lineup reminder (today is a window's first day, with the 1:00 PM lock), and no member-topic alerts.~~ The new code is running now.
- Each member must create a topic on `/admin/notifications` and subscribe in ntfy. Both are "no" now, so the restart matters only after that.
- For `docs/collector.md`: a restart needs the old `node` stopped as well (`Stop-ScheduledTask` alone leaves it running). A safer restart is `Stop-ScheduledTask "FFI Collector"; Get-Process node | Stop-Process -Force; Start-ScheduledTask "FFI Collector"` from an admin shell. That form stops every `node` on the PC.
