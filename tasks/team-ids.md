# Plan: Match fantasy team IDs to the 2026 draft order

Status: draft, waiting for plan check and Andrew's approval
Builder: Claude (proposed). Reviewer: Codex.

## Goal
For 2026-27, `fantasy_team_id` equals the team's draft number.

| ID | Now | New |
|---|---|---|
| 1 | MB | AS |
| 2 | AS | BJ |
| 3 | SL | SL |
| 4 | DD | MB |
| 5 | Len | John B |
| 6 | Brandon | DD |
| 7 | John B | Len |
| 8 | BJ | Brandon |

## Current state (checked 2026-11-30)
- `fantasy_lineups`, `fantasy_matchups`, `fantasy_rosters`, `fantasy_roster_moves` and `fantasy_lineup_proposals` have no rows, so no history needs remapping.
- `fantasy_team_seasons.draft_order` for 2026 already matches the new numbers.
- `draft_selections` and `draft_configurations` identify teams by code, so they do not change.
- `python/espn_config.py` (`FANTASY_TEAMS`) and the example in `python/README.md` use the old IDs. Running `seed-fantasy` would restore them.

## Steps
- [ ] In one transaction: stop if any of the empty tables above now has rows; back up `fantasy_teams` and `fantasy_team_seasons`; set `name` and `short_code` per ID; set 2026 `draft_order` equal to the ID.
- [ ] Update `FANTASY_TEAMS` and the README example.
- [ ] Search code, SQL and tests for assumptions about the old IDs.
- [ ] Run `npm test`, `npm run test:py` and `npm run build`; check team names on the home, matchup, scoreboard and admin pages.

## Timing
Do this before saving any matchups or lineups. After that, every saved row would need remapping.

## Risks
- Old CSV files that contain team IDs would attach rows to the wrong teams if imported again.
- IDs are shared by all seasons. Renumbering again in a later season would require remapping history.

## Open question
For later seasons, keep these IDs permanent and use `fantasy_team_seasons.draft_order` as that season's team number? (Recommended.)

## Plan check findings
(Codex adds gaps and risks here.)
