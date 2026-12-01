# Fantasy team IDs match the 2026 draft numbers

Status: done 2026-11-30. Andrew approved it and skipped the plan check.

| ID | Before | Now |
|---|---|---|
| 1 | MB | AS |
| 2 | AS | BJ |
| 3 | SL | SL |
| 4 | DD | MB |
| 5 | Len | John B |
| 6 | Brandon | DD |
| 7 | John B | Len |
| 8 | BJ | Brandon |

## What changed
- Confirmed first that lineups, matchups, rosters and trades had no rows.
- Saved the previous rows in `backups/fantasy-teams-before-renumber-20261130.json`.
- Ran `seed-fantasy` for season 2026, which set team names, codes and `draft_order`.
- Updated `FANTASY_TEAMS` in `python/espn_config.py` and the README example.
- Old CSV files that contain team IDs would attach rows to the wrong teams if imported again.

## Before the next draft
Team numbers are redrawn every year, but IDs are shared by all seasons and now have to stay stable once 2026 rows reference them. Reassigning them as is would show past results under the wrong teams. Choose one:
1. Keep permanent IDs and show each season's number from `fantasy_team_seasons.draft_order` (recommended).
2. Reassign IDs yearly and remap every stored row.
