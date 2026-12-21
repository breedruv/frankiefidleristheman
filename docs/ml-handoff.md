# ML model handoff (projections)

Projections are advisory: they show on `/matchup` for the A/S team and never count toward scoring, standings or lineups. Plan and status: `tasks/projections-matchup.md`. The model is trained on Andrew's main PC (the separate `College-Basketball` repo) and runs on the 24/7 PC; this app only receives its output.

## Flow (settled 2026-12-19)
1. **Export (main PC):** after a retrain or roster change, `python export_live_bundle.py --dest <24/7 PC bundle> --code-only` copies the model, scripts and draft file to `CBB Data Collector\ML Points model\live_bundle` on the 24/7 PC.
2. **Overnight run (24/7 PC):** the "CBB Overnight Projections" scheduled task runs `live_bundle\run_overnight.cmd` daily at 3:00 AM ET (about 40 minutes). It collects the night's ESPN box scores into the bundle's own archive, refreshes rosters and schedules, projects the scoring window under way and the next one (`weekly_<start>_games.csv`), and calls the importer for each window.
3. **Upload:** `node scripts/import-projections.js <weekly_<start>_games.csv> --season 2026 --end <window end>` (called by `live_projections.py --push` from this clone) upserts games from today (Eastern) on into `player_projections`.
4. **Display:** `/matchup` shows the newest run per player and game as "Proj 14.4 (4-22)" in each roster game cell and in the lineup game dropdown.

It does not run during the day: the model uses completed games only, so reruns before the night's games finish would not change the numbers, and live scoring stays with the collector.

## Model output read by the importer
`weekly_<start>_games.csv` from the model's `weekly_projection.py` (all 144 drafted players): `Player ID` and `Game ID` (ESPN ids, the same as `players.player_id` and `games.game_id`), `Date`, `Projected PTS`, `Low (10%)`, `High (90%)`, `Chance Plays` ("98%"), `If He Plays`. Other columns are ignored. Unreadable rows are skipped and listed; the rest load.

`run_at` is the file's modified time, so re-importing the same file stores nothing new. Every run is kept for accuracy checks; `player_projections_latest` holds the newest per player and game.

## Commands (24/7 PC)
- Dry run: `node scripts/import-projections.js "<bundle>\app\outputs\weekly_<start>_games.csv" --dry-run`
- Upload a window by hand: the same without `--dry-run` (add `--all-dates` to include games that already tipped).
- One model cycle by hand: `<bundle>\run_overnight.cmd` (or `run_live.cmd --once` without the upload).
- Log and status: `<bundle>\app\outputs\live_projections.log`, `live_status.json` (`last_error`).

## Setup notes for the 24/7 PC
- Python 3.14 venv (`setup.cmd`, pinned to `py -3.14` here because the PC's default is 3.15 rc); the model file needs the matching lightgbm / scikit-learn / numpy / pandas.
- The VC++ runtime is not installed, so `vcomp140.dll` and `msvcp140.dll` were copied from `sklearn\.libs` into `.venv\Lib\site-packages\lightgbm\bin`. Redo after recreating the venv, or install `vc_redist.x64` as administrator.
- The upload uses `.env.local` in this clone (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).

## Also available
`python python/export_projection_targets.py --days 7 --out projection_targets.csv` lists each drafted player and upcoming game with the site's ids (read-only), for checking coverage.

## Open
- A narrower insert-only key for the upload instead of the service-role key.
- Rerun after a rostered player's injury change.
