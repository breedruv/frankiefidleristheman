# Plan: Lineup spreadsheet importer

Status: built, merged and pushed 2026-11-30; review still open. Andrew approved building without a plan check.
Builder: Claude. Reviewer: Codex.

## Result
- `python/import_lineups.py` and `tests/test_import_lineups.py`; Round 1 lineups saved (54 names matched, `Dulijovic` -> Asim Djulovic and `Kharchakov` -> Ivan Kharchenkov, confirmed by Andrew).
- Default-game rule added as `fantasy_default_game` and applied to the database; it matched all 140 drafted players who played Nov. 9-15, including 2 who sat out their first game.
- Round 1 and regular-season Weeks 1-14 matchups loaded from Admin weeks.
- Scoreboard opens the current window and shows opponents and headshots.
- Follow-up: stored game dates hold UTC days again; scoring and the importer use the tip time's Eastern day.

## Review findings
(Codex adds findings here.)

## Decision (2026-11-30)
Andrew uploads every time, so the first version is a script run on Andrew's PC. A web upload can come later.

## Goal
Andrew runs a script on the league's lineup workbook (`.xls`), reviews the matches, and saves all eight official lineups for a scoring window.

## Current state (checked 2026-11-30)
- No 2026 rows in `fantasy_lineups` or `fantasy_matchups`. Christmas Round 1 runs Nov. 30-Dec. 6.
- With no saved lineups, live scoring has no lineup players to follow and the scoreboard has nothing to total.
- All 144 draft selections are saved (18 per team).
- `fantasy_team_id` equals the 2026 draft number (`tasks/team-ids.md`).
- `lib/fantasyCsv.js` and `/admin/import` accept CSV with numeric player and game ids only.

## Source file (one sample: "Preaseason Tournament Game 1 - Lineups.xls")
- Legacy binary Excel. Sheets: `Scoreboard`, `Bracket`, `Rosters`, hidden `Bets`. Only `Scoreboard` is needed.
- Eight blocks in two rows of four. Block header is `<team number> <code>`, for example `1 AS`.
- Each block has columns `slot`, `gm`, `player`, `team`, with rows C, F, F, G, G, Total, T1, T2.
- Player is usually a last name only. College is free text (`Illini`, `Mizzou`, `WF`, `Dud`).
- `gm` is blank, `2`, or text such as `2 (Bay)`.
- The workbook also holds private league details (phone number, payments). Do not commit it or copy it into the project.
- Python `xlrd` read the sample successfully.

## Matching rules
- Team: match the code to `fantasy_teams.short_code`. Numbers are redrawn yearly, so warn if the sheet number differs from the database id.
- Player: search only that team's current roster (draft selections plus trades), by last name ignoring case, punctuation and suffixes.
- If two roster players share a last name, use the college text (MB has two players named Brown). If still unclear, require a choice.
- Never auto-accept a close spelling. Suggest it and require confirmation. In the sample, a manual comparison found 54 of 56 names match; `Dulijovic` and `Kharchakov` are misspelled.
- Game: blank means no specific game (store no game id). A number N means the player's college team's Nth scheduled game in the window. If the opponent in parentheses disagrees, or game N does not exist, require a choice.

## Behavior
1. `python python/import_lineups.py "<file.xls>" --season-type christmas --week 1`; without a window, use the current one and show it.
2. Default is a preview of all 8 teams x 7 slots: sheet text, matched player, game, warnings, and differences from saved lineups. No writes.
3. Unresolved rows show numbered choices from that team's roster. Record choices with the command so a rerun gives the same result.
4. Warn on position mismatch. Block duplicate players in a lineup and unresolved rows.
5. `--apply` writes all eight lineups in one request. Allowed after the 1:00 PM lock.
6. The imported `AS` lineup replaces the Team Lineup. Personal proposals are untouched.

## Steps
- [ ] Add `xlrd` to the Python requirements.
- [ ] Parser and matcher with `unittest` tests, using a made-up cell grid with no private data.
- [ ] Script with preview, choices and `--apply`, using the existing Supabase REST client.
- [ ] Preview the sample file, compare all 56 slots with the sheet, run `npm run test:py`.
- [ ] Add the command to `python/README.md`.

## Done when
- The sample needs a choice only for the two misspellings, and every `2` resolves to the right game.
- Nothing is written without `--apply`.
- The saved lineups appear on the scoreboard.

## Related scoring gap
The workbook says an unspecified game counts as the **first game the player plays**, and a numbered game means that **scheduled** game. `fantasy_lineup_scores` (`db/live-scoring.sql`) uses the team's first scheduled game when none is given, so a player who sits it out scores nothing even if they play later in the window. `fantasy_lineup_details` and live scoring need the same check.

## Answers (2026-11-30)
1. The first game the player actually plays counts. Fixed in this task.
2. Same layout each time; team numbers move around.

## Plan check findings
(Codex adds gaps and risks here.)
