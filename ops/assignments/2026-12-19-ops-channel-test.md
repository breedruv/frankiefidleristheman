# Test the assignment channel

## Goal
Prove an assignment reaches the 24/7 PC with a ntfy push and that a report comes back without copy and paste.

## Steps
1. `git pull` in the main clone.
2. Run `python python/check_game_dates.py` and record the output.
3. Read the newest `collector_heartbeat` row's age (the log `logs\collector.log` is enough) and say how old the last heartbeat is.
4. Check whether the 4 AM stats run and the 5 AM schedule run happened on the new code (log lines or `sync_log`).
5. Write the report in the `collector-ops` worktree and push it.

## Done when
A report named `2026-12-19-ops-channel-test.md` exists on `collector-ops`. In it, say whether a "New assignment for the 24/7 PC" ntfy push arrived on Andrew's phone (ask Andrew; you cannot see the phone) and roughly when it should have fired.

## Do not
Edit app code, run SQL, or put secrets in the report.
