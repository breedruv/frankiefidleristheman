# Exhibition games

Exhibitions are finished for the 2026 season (confirmed 2026-11-30). The unused app switches are still to be removed. The rest is reference for a future season.

- Exhibition games removed (2026-11-22, Andrew): the 124 exhibition games and their 1,959 `player_games` rows were deleted because they caused more issues than they helped. They are saved in `backups/exhibition-games-2027-20261122.json` (restore by upserting `games`, then `player_games`); the source workbook is unchanged. The exhibition switch in Player Focus now has no data to add.
- Player Focus has an in-place "Include exhibitions in stats" switch. Off shows regular-season games only; on recomputes averages and last-five from regular plus exhibition games in the active ESPN source season. Missing stats stay blank. Exhibition box scores with missing minutes count toward other averages, while MPG uses reported minutes only.

## Collection
- The manual exhibition source workbook is `College-Basketball-Exhibition-Box-Scores-2026(1).xlsx`; imported exhibition games use `games.is_exhibition = true` and retain workbook IDs such as `G01` in `games.source_game_label`. The workbook and its backups were removed from the project on 2026-11-30; recover it from Git history before running the exhibition scripts.
- Exhibition collection is separate from the ESPN schedule/stat pipeline. Only games explicitly identified as exhibitions are eligible; skip regular-season games so ESPN remains responsible for those.
- Hoops HD's 2026-27 open-exhibition page is the schedule source of truth. Filter for games involving `AVAILABLE_TEAMS`; unresolved ESPN name matches need human review. Use the linked official college box score when available, and do not import stats until a complete box score is published.
- Prefer linked official box-score PDFs for exhibition stat collection. If a PDF is unavailable or unsupported, allow stats to be entered manually in the workbook's `Player stats` sheet; inspect school HTML box-score formats as a fallback, with LSU's format still to be reviewed.
- Initial collection must use a review/approval step before database writes. Capture the official source URL and leave unreported stats blank.
- Match players using jersey number and team as the initial signal, then compare names. Flag substantially different names, ambiguous matches, and unresolved player IDs for human review; do not automatically attach stats based on number alone.
- ESPN remains the primary player identity system. A player absent from ESPN must use the separately agreed special handling process rather than receiving a guessed ESPN ID. Workbook-supplied team IDs may reflect team affiliation more accurately than ESPN's current roster assignment for exhibition stats.
- Exhibition game rows are marked and displayed with an “(Exhibition)” label; they must remain distinguishable from regular-season stats.

## PDF parser
- Run `python/parse_exhibition_pdfs.py` to create `exhibition-pdf-import-review.csv`; it does not write to the database.
- The review carries `source_game_label`, game date, ESPN source season, exhibition flag, game scores, source URL, extracted stats, and local PDF path. Resolve `source_game_label` to the database game row during a future import.
- Fill `player_id` and `team_id` only when both jersey and normalized player name match the ESPN roster. Jersey-only/name-only suggestions stay in candidate columns for human review. Duplicate source rows are flagged and withheld from import IDs.
- Preserve PDF player-stat section boundaries and original page numbers; assign each section to a workbook team only when player point totals match that team's final score. Match against that team's ESPN roster only, and include source team name/ID plus per-team point validation in the review CSV. Unassigned sections stay unresolved.
- Compare parsed player-point totals with each game's final score; if totals differ, withhold otherwise exact IDs and flag the whole game for review.
- `--update-links` repairs workbook `Local PDF` links from game-ID and matchup-matched local PDF filenames. `--game G## --append` supports targeted updates when a PDF is added later.
- Parse final box-score pages only. Half-by-half-only PDFs and unsupported layouts stay in review; no stats are silently imported.
