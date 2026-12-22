# Player projections on /matchup

Builder: Claude. Reviewer: Codex. Status (2026-12-21): first version built on branch `projections` from the main PC (Python CSV importer, points only); combined with the 24/7 PC version on branch `projections-ml` and pushed with Andrew's approval. Codex review still to do.

## Decisions (Andrew)
- Projections help AS (Andrew and Sam's team) see what players might score in available games on `/matchup`.
- Projections are advisory only. They never count toward scoring, standings or lineups.
- 2026-12-19: the ML model runs on the 24/7 PC overnight and writes projections to the site in the morning. It does not run every 5 minutes: live scoring stays the collector's job, and the model only uses completed games.
- 2026-12-21: show only the projected points ("Proj 14.4 pts"), not the 10th-90th percentile range; the range stays stored.
- 2026-12-21: combine the two versions with the 24/7 PC design as the base (range and chance stored, no foreign keys, Node importer that reads the model's output directly); keep the main PC's dropdown display and target export; retire the Python importer.

## Success
- `player_projections`: one row per player per game per run (projected points, 10th-90th percentile range, chance he plays, points if he plays, model version, run time). Every run is kept.
- `/matchup` shows the newest projection in each available-game cell and the lineup game dropdown for AS players; nothing is shown when none exists.
- The upload is safe to re-run (same file, same `run_at`, no duplicates).
- Current-window projections are in by about 4 AM ET, before the 1:00 PM lineup lock on a window's first day.

## What is built
1. `db/player-projections.sql`: table (key `player_id, game_id, model_version, run_at`; ESPN ids; fantasy season; checks on points and model version), view `player_projections_latest`, service-role only. No foreign keys: the model reads ESPN directly and can see a game or player before the site's tables do, and one missing id must not block a night's upload.
2. `scripts/import-projections.js`: the path and arguments `live_projections.py --push` already calls. Uploads games from today (Eastern) on; `--dry-run`, `--from`, `--all-dates`.
3. `lib/projections.mjs`: CSV to rows, newest run per player and game, label and hover text. Tests: `tests/projections.test.mjs`.
4. Matchup page: reads the view for the AS roster and the window's games; "Proj 14.4 pts" in game cells (hover: chance he plays) and the dropdown; an "updated" line above the roster. A missing table only logs a warning.
5. 24/7 PC (outside this repo): `ML Points model\live_bundle\run_overnight.cmd` and the "CBB Overnight Projections" task (3:00 AM daily). Details: `docs/ml-handoff.md`.
6. Kept from the main PC version: `python/export_projection_targets.py` (read-only coverage check). Removed: `python/import_projections.py` and its tests (old CSV format and foreign-key checks).

## Scheduled task (administrator PowerShell on the 24/7 PC)
```powershell
$b = "C:\Users\QBUser\Documents\VS code\CBB Data Collector\ML Points model\live_bundle"
Register-ScheduledTask -TaskName "CBB Overnight Projections" `
  -Action (New-ScheduledTaskAction -Execute "$b\run_overnight.cmd" -WorkingDirectory $b) `
  -Trigger (New-ScheduledTaskTrigger -Daily -At 3:00AM) `
  -Principal (New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType S4U) `
  -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 15))
```

## Open / later
- A narrower insert-only key for the upload instead of the service-role key.
- Notification center "Model run" category (failed run, projections older than 36 hours) can read `player_projections.run_at`.
- Projections for the opponent's players.
- A re-export from the main PC (`--code-only`) may overwrite `setup.cmd` (pinned to `py -3.14` on the 24/7 PC); `run_overnight.cmd` is not part of the export.

## Review findings
(Codex)
