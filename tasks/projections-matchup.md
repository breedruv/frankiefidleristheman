# Player projections on /matchup

Builder: Claude. Reviewer: Codex. Status: plan, not approved.

## Decisions (Andrew)
- Projections help AS (Andrew and Sam's team) see what players might score in available games on `/matchup`.
- Build against a table filled by CSV import first; the live ML model connects later (bottom of `tasks/todo.md`).
- Projections are advisory only. They never count toward scoring, standings or lineups.

## Success
- `player_projections`: one row per player per game: player, game, projected points, model version, run time. Every run is kept (history for accuracy checks later).
- `/matchup` shows the latest projection next to each available game for AS players; nothing is shown when none exists.
- A CSV import fills the table and is safe to re-run.

## Steps
1. Migration for `player_projections` (read for members; writes server-only or service role).
2. `python/import_projections.py`: reads a CSV, upserts through Supabase REST (same pattern as the other importers).
3. Matchup page: show latest projection per player and game, AS only.
4. Tests: import (fixture CSV), latest-run selection, display with and without data.
5. Docs: `docs/season.md`, `docs/data.md`.

## CSV columns (draft)
`player_id` (or name + team), `game_id` (or date + opponent), `projected_pts`, `model_version`, `run_at`.

## Notes to run on the ML PC (upload straight to Supabase)
Do this after the importer exists.
1. Install Python 3 and `pip install requests python-dotenv`.
2. Create a local `.env` (never commit it) with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The service-role key has full database access: keep it only on that PC and the 24/7 PC.
3. Have the model write a CSV with the columns above.
4. Run `python python/import_projections.py path\to\projections.csv` (copy that script and `python/http_utils.py` to the ML PC or clone the repo).
5. Check rows in Supabase, then check `/matchup`.
6. Re-running with the same `model_version` and `run_at` must not create duplicates.
Open: a narrower, insert-only key for the ML PC instead of the service-role key.

## Open questions
- How games are identified in the model's output (game id, or date + team).
- Where the importer lives for the ML PC (this repo, or `College-Basketball`).
