# Plan: Lineup spreadsheet importer

Status: draft, waiting for plan check and Andrew's approval
Builder: Claude (proposed). Reviewer: Codex.

## Goal
Andrew or Sam uploads the league's lineup workbook (`.xls`), reviews the matches, and saves all eight official lineups for a scoring window.

## Current state (checked 2026-11-30)
- No 2026 rows in `fantasy_lineups` or `fantasy_matchups`. Christmas Round 1 runs Nov. 30-Dec. 6.
- With no saved lineups, live scoring has no lineup players to follow and the scoreboard has nothing to total.
- All 144 draft selections are saved (18 per team).
- `lib/fantasyCsv.js` and `/admin/import` accept CSV with numeric player and game ids only.

## Source file (one sample: "Preaseason Tournament Game 1 - Lineups.xls")
- Legacy binary Excel. Sheets: `Scoreboard`, `Bracket`, `Rosters`, hidden `Bets`. Only `Scoreboard` is needed.
- Eight blocks in two rows of four. Block header is `<team number> <code>`, for example `1 AS`.
- Each block has columns `slot`, `gm`, `player`, `team`, with rows C, F, F, G, G, Total, T1, T2.
- Player is usually a last name only. College is free text (`Illini`, `Mizzou`, `WF`, `Dud`).
- `gm` is blank, `2`, or text such as `2 (Bay)`.
- The workbook also holds private league details (phone number, payments). Do not commit it or store the file.

## Matching rules
- Team: match the code to `fantasy_teams.short_code`. **Never use the number**: the sheet's `1` is AS, but database `fantasy_team_id` 1 is MB.
- Player: search only that team's current roster (draft selections plus trades), by last name ignoring case, punctuation and suffixes.
- If two roster players share a last name, use the college text (MB has two players named Brown). If still unclear, require a manual choice.
- Never auto-accept a close spelling. Suggest it and require confirmation. In the sample, a manual comparison found 54 of 56 names match; `Dulijovic` and `Kharchakov` are misspelled.
- Game: blank means no specific game (store no game id). A number N means the player's college team's Nth scheduled game in the window. If the opponent in parentheses disagrees, or game N does not exist, require a manual choice.

## Behavior
1. Member-only upload on the Admin import page; the member picks the scoring window (default: current).
2. Preview all 8 teams x 7 slots: sheet text, matched player, game, warnings. Unresolved rows have a picker limited to that team's roster.
3. Warn on position mismatch. Block duplicate players in a lineup and unresolved rows.
4. Show differences from lineups already saved for that window.
5. Save only on confirm, all eight together, validated again on the server. Allowed after the 1:00 PM lock.
6. The imported `AS` lineup replaces the Team Lineup. Personal proposals are untouched.
7. Refresh the home, matchup and scoreboard pages.

## Steps
- [ ] Choose an `.xls` reader for Node (SheetJS from its official distribution is the candidate; check version, license and known vulnerabilities).
- [ ] Pure parser and matcher in `lib/lineupImport.mjs` with tests, using a made-up cell grid with no private data.
- [ ] Upload, preview and confirm screen, with server-side member check, file size limit and validation.
- [ ] Import the sample file, compare all 56 slots with the sheet, run `npm test` and `npm run build`.

## Done when
- The sample imports with only the two misspellings needing a choice, and every `2` resolves to the right game.
- Nothing is written before confirm, and signed-out requests are rejected.
- The saved lineups appear on the scoreboard.

## Related scoring gap
The workbook says an unspecified game counts as the **first game the player plays**, and a numbered game means that **scheduled** game. `fantasy_lineup_scores` (`db/live-scoring.sql`) uses the team's first scheduled game when none is given, so a player who sits it out scores nothing even if they play later in the window. `fantasy_lineup_details` and live scoring need the same check.

## Open questions
1. Upload inside the app (planned) or a script run on a PC? Andrew's first thought was a script. The sample is 458 KB, within web upload limits; a Node `.xls` reader is still untested.
2. Confirm the game rule above. Fix it in this task or with matchup winners?
3. Will later files keep this layout, one file per scoring window?

## Plan check findings
(Codex adds gaps and risks here.)
