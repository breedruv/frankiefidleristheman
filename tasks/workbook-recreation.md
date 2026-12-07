# Recreate the league workbook in the app

Status: idea only. Andrew wants the whole league workbook rebuilt in the app (decided 2026-12-05, in the chat that built the commissioner lineup page). Not planned yet; start with a plan per AGENTS.md (plan, plan check by the other tool, approval, build, review).

## What is already built (do not redo)
- `/commissioner`: PIN-gated lineup entry, per-window lock, Download for Excel for the lineup block B31:AA51. See `tasks/commissioner-lineups.md`. It is on branch `commissioner-lineups` until merged.
- Scoreboard, matchups, rosters, draft board and the importer for the lineup workbook (`python/import_lineups.py`).

## What we learned about the workbook
Source: `Preaseason Tournament Game 1 - Lineups(1).xls` (the file may differ in other seasons). Sheets: `Scoreboard` (957 rows x 68 columns, 249 merged ranges), `Bracket`, `Rosters`, `Bets`. Only `Scoreboard` was inspected; the other three were not opened. Cell positions below are 1-based rows and letter columns.
- **Standings table (rows 3-12, B-I):** `RESULTS THROUGH WEEK`, then TM, W, L, Pts., Avg., IOU, OW per team. Also `LEAGUE AVERAGE`, a `PAYOUTS` / `Settled` block, `SEASON: FIRST $175 SECOND $75`, `PLAYOFFS: $275, $100, $50, $25`, and the risk and reward rule `LOSS = -10  WIN = +5  OW = +20 (+25 with the win)`.
- **Hall of fame (columns O onward, rows 3-29):** year, league champ, season winner and JC (Jeff Crose tournament) winner, 1991 through 2028.
- **Points by week (about AD-AW, rows 5-16):** per team, weeks 1-15, a TTL column, and Gm1-7 / Gm8-14 splits.
- **Money and dues (rows 18-29):** per team, dues (-100 or -147), weekly money columns, TTL, wins, OWs and losses.
- **Lineup blocks (B31:AA51):** the part the commissioner page already produces. Two bands of four teams, block starts at columns B, H, P, V. Slot rows C, F, F, G, G, Total, T1, T2; player names are merged across two columns. Verified: 66 merges.
- **Schedule grid (about AD-AU, rows 33-48):** team-by-week opponent numbers for D21-31, J1-3 ... F22-28, M1-7, plus `Avg. Points Against`, `Position Game`, `Regular Season Schedule`, `PLAYOFFS` and a `Trade Cut-off` note (`WITH WK 11 LINEUPS`).
- **Rule text (rows 54-58):** game 2 or 3 rule and `YOU ARE PLAYING THE PLAYER NOT THE TEAM...`.

## Things the next plan has to settle
- Which parts of the workbook the app replaces, and which stay in Excel (for example money, dues, hall of fame, bets).
- Whether league money (dues, payouts, risk and reward, bets) belongs in the app at all. AGENTS.md keeps features focused on in-season tracking and the draft; money tracking is not in that scope, so this needs Andrew's decision.
- Where the other sheets (`Bracket`, `Rosters`, `Bets`) fit; inspect them first.
- How yearly team numbers and past seasons are kept (`tasks/team-ids.md`).
- Whether Excel stays the system of record for anything, and what the import and export paths are.
- Scoring rules are in AGENTS.md and are not to be changed by this project.

## Andrew's decisions (2026-12-05, after the formatted lineup export)
- Weekly player stats (the score column in each lineup block) are always typed by hand into the workbook. The workbook's formulas take care of the display (Total is `=SUM` of the five starters). The app never exports scores.
- The `Rosters` sheet should be generated from the rosters in the database, and must reflect trades. See `tasks/roster-export.md`.
- Previous weeks' totals and the rest of the in-season sheet updates come later, during the season, with real examples of each change as it happens. Do not design them yet.
