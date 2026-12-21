# Model backtest: what v4 would have projected for games already played

## Goal
Produce v4's projections for this season's completed games, using only what was known at the time, so the dev PC can score them against the actual points and against Andrew's formula (last 5 average adjusted for KenPom opponent defense). This PC only produces the model's numbers. The dev PC does the scoring.

## Which games
- Every player drafted in 2026 (all 144, the same list the overnight run uses).
- Every regular game of the player's college team from the start of the season through Dec. 20, 2026. No exhibitions. Keep games the player did not play.

## Two sets of projections
- `day`: for each game, use only data from before that game's date (Eastern).
- `window`: for the games of these scoring windows, use only data from before the window's first day: Nov. 30-Dec. 6, Dec. 7-13, Dec. 14-20. This is what was available at the 1:00 PM lineup lock.

## Steps
1. `git pull --ff-only` in the main clone.
2. Read the model code in `CBB Data Collector\ML Points model\live_bundle`. Before running anything, find out:
   - the latest game date in the model's training data, and in the data used to tune or choose it;
   - whether any 2026-27 game was in either;
   - which inputs can be rebuilt as of a past date and which only exist as of today (rosters, schedule, injuries, ratings).
3. Copy the bundle to a new scratch folder outside this repo and run the backtest from the copy, so the live bundle and the 3 AM task are not touched. Do not retrain.
4. Filter the data by date as above. Check at least three games by hand: no input may come from that game or a later one.
5. Write one file, `ops/reports/2026-12-21-model-backtest.csv`, in the `collector-ops` worktree, with these columns:
   `As Of` (`day` or `window`), `Date`, `Game ID`, `Player ID`, `Player`, `Projected PTS`, `Low (10%)`, `High (90%)`, `Chance Plays`, `If He Plays`
   `Game ID` and `Player ID` are the ESPN ids, as in `weekly_<start>_games.csv`.
6. Write the report, `ops/reports/2026-12-21-model-backtest.md`, and commit and push both files to `collector-ops`.

Also include in the report:
- the answers from step 2, and any input that could not be rebuilt as of the date (say what was used instead);
- the model's own saved test results, if the bundle has them (average miss, the games and dates tested);
- whether the "CBB Overnight Projections" scheduled task is registered, its last run and result (read-only);
- whether the model uses injury information, and from where.

## Done when
Both files are on `collector-ops`, every drafted player with a completed game has a `day` row for each of those games, and the report states the training cutoff. If a fair as-of-date run is not possible, report status "blocked" and say why instead of sending numbers that used later information.

## Do not
Upload anything to `player_projections` or write to Supabase in any way, retrain or edit the model in the live bundle, change the scheduled tasks, restart the collector, edit app code, or put keys in a report. The CSV is the one extra file allowed in `ops/reports/`.
