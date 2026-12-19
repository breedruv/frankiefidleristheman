# Update the collector and check game dates

## Goal
The 24/7 PC runs the current code, and game dates stay on the Eastern day.

## Steps
1. In the repo folder: `git pull`, `npm ci` if `package.json` changed, `pip install -r python/requirements.txt` if it changed.
2. `Stop-ScheduledTask "FFI Collector"; Start-ScheduledTask "FFI Collector"`.
3. Confirm you received the "Collector started" ntfy push and `logs\collector.log` shows a fresh heartbeat.
4. Run `python python/check_game_dates.py` and record the output.
5. Set up the report folder (see `ops/README.md`) and write your report there.

## Done when
A heartbeat newer than 10 minutes, the date check reports 0 mismatched rows, and a report exists on `collector-ops`.

## Do not
Edit app code, run SQL, or put secrets in the report.
