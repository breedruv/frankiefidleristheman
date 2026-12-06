# Rosters sheet export from the database

Status: plan, awaiting Andrew's approval. Builder: Claude. Reviewer: Codex (plan check first).
Decision (2026-12-05): the workbook's `Rosters` sheet is filled from the DB rosters, including trades, instead of retyping.

## What the sheet looks like now (from `Preaseason Tournament Game 1 - Lineups(1).xls`, sheet `Rosters`)
- Row 1 draft order 1-8, row 2 franchise order, row 3 owner codes in columns C:J (AS, BJ, SL, MB, John B, DD, Len, Brandon). Column B holds group labels.
- Position groups per team: C rows 4-6 (3), F rows 8-12 (5), G rows 14-18 (5), SUPP rows 20-24 (5), then four `Trades` rows 26-29. 18 players per team, so 3+5+5+5.
- Each cell is free text: `<round> - <Last> - <College>`, or `F - ...` for the franchise pick. SUPP cells are `<position> - <Last> - <College>`. Typing is inconsistent (case, separators, abbreviations).
- Text outside the grid (K4:K17: payment and contact notes) and rules text (rows 31-49) must not be touched.

## Goal
One download that fills C4:J24 (and the Trades rows) from the database, with the sheet's formatting, so pasting keeps the look and nobody retypes a roster.

## Success
- Eight columns of 18 players each match `draft_selections` for the fantasy season, with trades layered on top via `effectiveOwners` (`lib/effectiveRoster.mjs`), as of today.
- A trade moves the player between teams on the next download, and the Trades rows list it.
- Paste into a workbook copy keeps formatting and does not disturb K4:K17 or the rule text.

## Steps
1. Inspect the `Rosters` formatting (borders, fonts, widths) like the lineup block. Reuse `scripts/extract-workbook-styles.py` with a region option; output a second styles file.
2. Add `lib/rosterGrid.mjs`: build the grid from picks, moves and teams. Reuse `effectiveOwners`; reuse the commissioner data loaders in `lib/commissionerData.js`.
3. Extend `lib/lineupXlsx.mjs` (or a sibling) to write that grid at its origin (`B1`/`C4` region) with its styles.
4. Add a download button. Location: `/commissioner` (PIN or member), or Admin. Open question below.
5. Tests: grid contents for a fixture with a trade; styles; paste region excludes K column.
6. Docs: `docs/season.md`, and note the decisions in `tasks/workbook-recreation.md`.

## Open questions for Andrew
1. Cell text: keep `<round> - <Last> - <College>` (and `F` for franchise)? Or just `Last - College`? The importer reads rosters from the DB, so this is display only.
2. Order inside each group: by round (as now)? A traded-in player has no round: place after the team's own picks and mark it (for example `T - Last - College`)?
3. Are the 5 SUPP rows the picks beyond the starting-position groups, shown with their drafted position as the prefix? Confirm how a player is assigned to C, F, G or SUPP so the export matches your sheet.
4. Trades rows: list each trade as text (`Last: BJ -> AS`), or leave blank because the traded players already move columns?
5. Where should the download live: `/commissioner`, Admin, or both?
6. Should a traded player appear in the new team's column immediately, even before the trade is effective for lineups?
