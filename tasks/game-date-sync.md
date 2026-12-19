# Keep game dates in sync from the schedule

Builder: Claude. Plan check and reviewer: Codex. Status: approved by Andrew 2026-12-18; built on branch `game-date-sync` (SQL, tests, check script). Not yet run in Supabase. ntfy alert on mismatch not built yet.

## Decisions (Andrew, 2026-12-18)
- The school schedule (`games`, refreshed from ESPN) is the single source for a game's date and time. Other tables follow it automatically.
- Done already: the 46 `player_games` rows with UTC dates (games 401919034, 401921735, 401925898) were corrected on 2026-12-18; old values saved in `backups/player_games-dates-20261218.json`.

## Goal
Whatever writes to the database (including an old collector copy that still sends UTC dates), the stored dates cannot disagree with the schedule.

## Success
- Insert or update `games.game_datetime`: `games.game_date` becomes the Eastern day of that time. A row with no time keeps the date it was given.
- Insert or update a `player_games` or `live_player_games` row: its `game_date` is copied from `games` for that `game_id`. A `game_id` with no `games` row keeps what was sent.
- Update `games.game_date` (postponement, moved tip): the matching rows in both stat tables change in the same transaction.
- A check query returns zero mismatches today.

## Steps
1. `db/game-date-sync.sql`: three triggers (BEFORE on `games`, BEFORE on the two stat tables, AFTER UPDATE on `games`), plus a one-time backfill.
2. Tests in the disposable PostgreSQL suites (`npm run test:db`): each success item above, including a UTC date sent by a writer being overwritten.
3. Check script `python/check_game_dates.py` (read-only); the collector reports mismatches through ntfy.
4. Run the SQL in the Supabase SQL editor after Andrew approves. Note it in `docs/data.md` (Game dates).
5. Still update the collector PC (`docs/collector.md`): the triggers hide the bug, they do not replace the fix.

## Later, not now
- Drop `game_date` from `player_games` and `live_player_games` and join `games` instead. Many queries read those columns, so this is a larger change.

## Open questions
- Confirm `games` is the "school schedule" source (no separate per-school schedule table is in the schema).
- Postponed games with no new time: decided to keep the old date (the default; tell Claude to change it).
