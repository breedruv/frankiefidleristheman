# ML model handoff (projections)

Projections are advisory: they show on `/matchup` for the A/S team and never count toward scoring, standings or lineups. Plan and status: `tasks/projections-matchup.md`. The model itself lives on the ML PC and in the separate `College-Basketball` repo; this app only receives its output.

## Flow
1. **Targets:** `python python/export_projection_targets.py --days 7 --out projection_targets.csv` writes one row per drafted player and upcoming game, with the `player_id` and `game_id` values the importer needs. It only reads.
2. **Model:** the ML PC produces `projected_pts` for each row.
3. **Upload:** the model writes a CSV with the columns below and runs the importer.
4. **Display:** `/matchup` shows the latest run for each player and game as "Proj N pts".

## Output CSV
```
player_id,game_id,projected_pts,model_version,run_at
5196946,401909793,17.3,v3,2026-12-19T12:00:00Z
```
`run_at` is optional (blank means the time of the import; a time with no zone is read as UTC). Every run is kept; the page uses the newest run per player and game. A file with any bad row is refused whole, so nothing half-loads.

## Run on the ML PC
1. Python 3 and `pip install requests` (the importer uses only that and the standard library).
2. Get `python/import_projections.py`, `python/espn_ingest.py`, `python/export_projection_targets.py` and `python/espn_config.py` onto the PC (a clone of this repo is simplest).
3. Create `.env.local` in the repo folder (never commit it) with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. That key has full database access: keep it only on the ML PC and the 24/7 PC, and never paste it into a chat or a file in git.
4. Dry run: `python python/import_projections.py projections.csv` prints counts and checks that every `player_id` and `game_id` exists. Nothing is written.
5. Upload: `python python/import_projections.py projections.csv --apply`.
6. Check `/matchup` on the week's window.

Re-running the same file is safe: the same player, game, model version and run time is stored once.

## Before the first upload
- Andrew approves applying `db/player-projections.sql` to Supabase (it creates the table; nothing else changes).
- Open: a narrower, insert-only key for the ML PC, instead of the service-role key.
- Later: the 24/7 PC pulls the model repo and runs predictions after the 5 AM ET schedule refresh and after a rostered player's injury change, then calls the same importer. Needs a direct connection to the 24/7 PC for the model files; see the bottom of `tasks/todo.md`.
