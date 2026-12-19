# Report: Test the assignment channel

## Status
Done. The assignment reached the 24/7 PC with a ntfy push, and this report came back on `collector-ops` with no copy and paste.

## What was done
1. Ran `git pull --ff-only` in the main clone: `main` went from `888cc92` to `873281e` at 11:25 AM ET.
2. Ran `python python/check_game_dates.py`.
3. Read the newest `collector_heartbeat` row from `sync_log` with a read-only Supabase REST query. The heartbeat isn't written to `logs\collector.log`.
4. Checked the 4 AM and 5 AM runs in `logs\collector.log` and `sync_log`, and compared their times with the clone's reflog.
5. Checked the ops inbox state (`logs\ops-seen.json`) and the log for ntfy errors.

## Results
- **Date check:** `0 mismatched rows`.
- **Heartbeat:** last written 11:24:48 AM ET on `FIC-JAX-L01`, 2.8 minutes old when checked at about 11:27 AM ET. No failing jobs.
- **4 AM stats run (new code):** yes. 4:00:34 AM ET: stats for 2 games (15 and 16 player rows), season 2027 averages refreshed, 798 shots from 7 games.
- **5 AM schedule run (new code):** yes. 5:01:47 AM ET, schedule synced.
- Both runs came from the git clone. The scheduled task points at the clone's `scripts\run-collector.cmd`. The collector started at 12:41 AM ET with the clone at `888cc92` (cloned 12:30 AM ET), and the clone wasn't pulled again until 11:25 AM ET.
- **Other jobs:** injuries ran hourly through 11:00 AM ET (roster 18, 0 changes). Live stats last ran 9:32 PM ET on Dec 18, which is expected with no relevant games since then. `npm run live:report`: 0 ESPN requests today, no failures.
- **ntfy push:** the assignment was committed at 1:22 AM ET. The ops inbox job saw it and sent "New assignment for the 24/7 PC" at about **1:26 AM ET** (`logs\ops-seen.json` was written at 1:26:25 AM). The log shows no ntfy error. **Andrew confirmed the push arrived on his phone.**

## Needs from the dev PC
- ~~`873281e` changes `lib/notify.js`, which the collector imports. The running collector still has the `888cc92` version loaded and needs a restart.~~ **Resolved (update, 11:37 AM ET):** Andrew restarted the "FFI Collector" task from an admin PowerShell at 11:36 AM ET, after stopping the old collector process. The collector now runs `873281e`. It logged "Collector started on FIC-JAX-L01 (lineup games)" at 11:36:35 AM, and a fresh heartbeat was written at 11:36:35 AM ET with no failing jobs. No repeated exits in the log. `npm ci` wasn't needed, because the dependencies didn't change.
- `873281e` also adds `db/notification-preferences.sql`. The collector doesn't apply schema changes, so the dev PC needs to confirm whether it is applied before any collector code depends on it.
- The heartbeat goes only to `sync_log`, not to `logs\collector.log`, so step 3's "the log is enough" doesn't hold. A read-only `sync_log` query works.
