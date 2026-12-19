# Report: Update the collector and check game dates

## Status
Done, with one item left for Andrew: confirm the "Collector started" ntfy push arrived on his phone. The agent can't see phone notifications.

## What was done
1. The 24/7 PC had been running the unzipped package, last updated Nov 30. The Dec 18 zip had been extracted into a nested folder and never took effect.
2. Installed Git: the portable build (signed by Git for Windows) went into the user profile, because the regular installer needs an admin prompt nobody can click over the VS Code tunnel.
3. Cloned `breedruv/frankiefidleristheman` (`main` at `888cc92`) next to the old package, copied `.env.local` in (git ignores it), and ran `npm ci`. `python/requirements.txt` is the same as the package's, so pip was not needed.
4. `scripts\paths.cmd` pins node, python and git for the scheduled task, so the ops inbox job can find git. It is excluded from git locally, so `main` stays clean.
5. Did not run `collector\setup.ps1`, because it is written for the zip layout. Andrew re-registered the "FFI Collector" task from an admin PowerShell instead, using the same settings, pointed at the clone's `scripts\run-collector.cmd`. He also stopped the old collector process.
6. Created the report worktree: `git worktree add -b collector-ops ../ffi-ops origin/main`, with upstream tracking of `main` removed. Git Credential Manager uses device-code sign-in, and push access to `collector-ops` is confirmed.

## Results
- Scheduled task: running from the git clone. It started at 12:41 AM ET on Dec 19 and logged "Collector started (lineup games)".
- Heartbeat: written at 12:41 AM ET, 4 minutes old when checked. No failing jobs.
- One-pass test from the clone: clean, ops inbox included. A first try failed on the inbox job, `spawn git ENOENT`, before git was on the task's PATH. One failure alert may have been sent for that.
- `python python/check_game_dates.py`: **0 mismatched rows**.
- Last runs before the update (ET): live stats at 9:32 PM Dec 18 (all relevant games final, no errors); injuries at 7:00 PM Dec 18 (18 roster players, no changes); final stats at 4:00 AM Dec 18 (5 games, no errors); schedule at 5:01 AM Dec 18 (2,944 games).

## Needs from the dev PC
- The 4 AM and 5 AM runs today are the first ones on the new code. I'll run the date check again after them.
- `collector\setup.ps1` assumes the zip layout. Running it from a git clone would register the task in `collector\`. Consider making it work from the repo root, or note in `docs/collector.md` that clones use the manual steps.
- The old package folder (`ffi-collector`) is no longer used. It stays on disk until Andrew decides to remove it.
