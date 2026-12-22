# In-season screens

Dashboard, matchup and lineup decisions. Scoring, lock time and calendar rules are in `AGENTS.md`.

## Home dashboard (signed in)
- The signed-in home dashboard is Andrew/Sam’s weekly command center; the signed-out post-draft home remains the public scoreboard.
- Its header identifies B Town Sparties with current rank, season W-L record, and OW record.
- The primary matchup view shows proposed C, F, F, G, G, T1 and T2 slots plus the weekly total.
- Roster rows provide a configurable season PPG or last-five PPG display, injury/availability status, and restrained game-week context. Each player links to their private detail page.
- Weekly highlights include the highest starting-five score and highest starting-five PPG, with the fantasy team shown for each. The average divides by starters who have played in the active scoring period, not all five starters.
- Andrew and Sam need separate, persistent proposed C/F/F/G/G/T1/T2 lineups. Both proposals are visible to both users and persist historically with the relevant scoring window.
- Each scoring window stores only each user's latest proposal, not an edit history.
- The dashboard displays Andrew’s and Sam’s proposals as mirrored vertical columns—C, F1, F2, G1, G2, then T1 and T2—for quick comparison. Each compact row shows only the slot, player name, and the player’s upcoming college opponent (for example, `C Player Name vs Team B`); detailed stats stay on the private Lineups page to avoid duplication.
- Each user’s Season PPG / Last 5 PPG dashboard choice persists as a personal preference.
- Historical weekly views must show the team, proposals, and data as they stood in that scoring window.

## Scoreboard
- Without a chosen phase or week, the scoreboard opens the current (or next) scoring window.
- Design for phones first (confirmed 2026-11-30).
- Design it for the whole league, not around A/S.
- Show the college team each player is playing.
- Show colleges by their ESPN abbreviation (confirmed 2026-11-30).
- Starter average divides by starters who have played in the scoring window, not always five.
- Phones: matchups start closed and open on tap.
- Computers (1000px and wider): two matchups across with every player showing (confirmed 2026-11-30).
- A "Highlight today's games" slide switch (right of the round picker) turns the game text yellow for players whose counting game is today (ET game day, which runs to 4 AM) and has not started. Live and finished games keep their usual colors. It is remembered on the device (confirmed 2026-12-08).

## Matchup selection
- Current Matchup selection: choose the active scoring window in Eastern time; otherwise select the next upcoming one, or allow advancing to the next matchup once the current game is complete. During overlap, show the Regular Season first and the Christmas Tournament second (Andrew, 2026-12-21; the Scoreboard follows the same order, `tasks/group-christmas-regular.md`). Provide a Christmas/Regular toggle during overlap.
- Christmas Tournament matchups advance automatically from finalized scoring results, with Andrew/Sam admin controls to manually override a bracket result or next pairing when needed.

## Matchup lineup workspace (confirmed 2026-11-26)
- The Matchup page reads persisted `fantasy_weeks` and uses the shared date-window logic to select the active or next relevant scoring window.
- The logged-in member edits their own proposal by default. A separate Team Lineup view edits the shared A/S lineup; saving a personal proposal never changes that shared lineup.
- A player may appear in a personal proposal and the Team Lineup at the same time, but cannot occupy multiple slots within one lineup.
- When a player is already assigned in another lineup, show the owner and slot (for example, “Sam G1”); show only the slot (for example, “G1”) when referring to the Team Lineup.
- Changing a slot to a player already in another slot swaps the players. Quick Add fills the next open eligible starter position first, then T1/T2.
- Each roster player has an expandable game table, latest game shown first, with controls to show 10 or all games. The selected scoring window’s multiple games remain selectable for each lineup slot.
- Proposal persistence is stored separately in `fantasy_lineup_proposals`; setup is in `db/matchup-proposals.sql` and `db/schema.sql`.
- The game-history panel looks up each player’s most recent game against an NCAA opponent on the selected scoring-window schedule.
- Matchup roster layout: position group tables place headshot/name, team, stats, a narrow visual spacer, then one game column per scheduled game in that scoring window. Do not render a separate Upcoming Games panel. Keep ESPN links on each game entry; player names are plain labels in this view.
- Each scoring-window game cell has a Select action that adds the player and that specific game to the active proposal/team lineup, using the next open eligible slot; if already selected, it updates the selected game. Show KenPom defensive rank and defensive efficiency for the NCAA opponent in each game cell when available.
- Projections (confirmed 2026-12-19, `tasks/projections-matchup.md`): each game cell and the lineup game dropdown show the newest ML projection, "Proj 14.4 pts" (expected points only, no range: Andrew 2026-12-21; the range is still stored; hover in the cell shows the chance he plays), with one "updated" time above the roster. Nothing is shown when there is no projection. Advisory only: projections never affect lineups, scoring, standings or results. Reads `player_projections_latest` (`db/player-projections.sql`); helpers in `lib/projections.mjs`.


## Commissioner lineup page (`/commissioner`)
Plan and decisions: `tasks/commissioner-lineups.md`. Unlisted, PIN-gated (signed-in Andrew/Sam skip the PIN). Pick a window, type each team's seven players (Tab, Enter or click picks; optional `gm` number), save per team, then "Download for Excel" saves a small .xlsx whose cells, merges and formatting (borders, fonts, alignment, and the Total `=SUM` formulas) match the league workbook (grid at B31:AA51; formatting captured by `scripts/extract-workbook-styles.py` into `lib/lineupStyles.mjs`, rerun it if the workbook's look changes): open it, copy B31:AA51 and paste at B31 of the league workbook (Excel refuses plain pasted text over merged cells, so the clipboard route does not work there). "Copy as text" remains for unmerged destinations. "Download rosters" saves `Rosters.xlsx` for the workbook's `Rosters` sheet (copy B3:J29, paste at B3): cells read `<round> - <Last> - <College>` (`F` for the franchise pick), supplemental picks (rounds 13-17) read `<position> - <Last> - <College>`; a traded-away player stays struck through in his original cell and appears in the new team's `Trades` rows, which are blank until a trade exists (`lib/rosterGrid.mjs`, trades via `fantasy_roster_moves`). A Matchups panel at the top has four slots (two team dropdowns each) for the window's pairings; an empty slot leaves teams unpaired, and "Not playing" lists them. It starts from the saved `fantasy_matchups` rows, otherwise from the fixed regular-season schedule (Weeks 1-14, by team number); tournament, Week 15 and playoff windows start empty until results exist (Phase 2, `tasks/commissioner-matchups.md`). "Save matchups" replaces the window's rows, both directions, in one transaction (`commissioner_save_matchups`), refusing a locked window or rows changed since the page loaded. The lineup cards group by the saved pairings.

Setup: run `db/commissioner-lineups.sql`, then `db/commissioner-matchups.sql`, then `db/matchup-team-lineup-save.sql`, in the Supabase SQL editor (lock table, lock and save functions; the last one is the lock-checked team-lineup save used by `/matchup`); set `COMMISSIONER_PIN` (4 digits) and `COMMISSIONER_SECRET` (16+ characters) in `.env.local` and Vercel. Logic lives in `lib/commissionerToken.mjs`, `effectiveRoster.mjs`, `lineupRules.mjs`, `windowLock.mjs`, `lineupGrid.mjs` (tests: `tests/commissioner.test.mjs`).

## Matchup results (`db/matchup-results.sql`)
Plan and decisions: `tasks/matchup-results.md`. `record_matchup_results()` runs every 15 minutes from pg_cron inside Supabase (not the PC, not page visits); `*/15` includes a run at 6:00 AM ET. For each window that has started it stores every team's starter, T1 and T2 points with a state per slot (`fantasy_slot_states`: final, waiting, no_game, stale or missing; blank games use `fantasy_default_game`, as the scoreboard does; only `player_games` proves a game finished, live rows are provisional), OW, and each matchup's computed result (`fantasy_decide_matchup`, mirrored by `lib/matchupResults.mjs` and parity-tested).

Freezing: the 6:00 AM run (it may start up to 2 minutes late, after taking the window's lock) captures the window and freezes it from that capture; the cutoff is the moment it reads the data (Andrew, 2026-12-08). It freezes automatically only a window it had already been recording; a first-ever run after the freeze time waits for confirmation. Anything unfinished, stale or missing becomes "needs review". If that run is missed, or the window ended before recording began, the window waits as "needs confirmation" with the latest scores; Andrew or Sam confirms it in Admin → Weeks, and the confirmation is refused (and the preview refreshed) if the scores, lineups, results or overrides changed since the page was loaded. Frozen scores and results never change; later lineup or pairing edits only set `inputs_changed`. Overrides (`results_set_override`, member-only) are stored separately and survive recording; reopen clears the override. Each result's version changes whenever either team's points or lineup inputs, its computed result, review state, change flag or override changes, so an old form is always refused. The member-only list is at the bottom of Admin → Weeks; it reads its windows, snapshots, results and scores in one call (`results_preview`), so a confirmation always matches what was on screen.

Deploy (also at the end of the SQL file): run `db/matchup-results.sql`; deploy the app; run `SELECT public.record_matchup_results();` once by hand and check its errors; confirm Round 1 (and any other ended window) in Admin → Weeks (an override alone does not confirm a window); then enable pg_cron and schedule the recorder every 15 minutes. Rollback: `cron.unschedule('matchup-results')` and revert the app; stored results stay.

## Database tests
`npm run test:db` runs every test plus the database suites (`tests/commissioner-storage.test.mjs`, `tests/matchup-results-storage.test.mjs`, `tests/matchup-team-lineup-save.test.mjs`) against a disposable local PostgreSQL 17: portable binaries in the ffi-postgres folder under %LOCALAPPDATA% (no Windows service), data in its `data` folder, listening on 127.0.0.1:54329, superuser password in `%USERPROFILE%\.ffi-test-pg`. The script starts the server if it is stopped. Each suite works in its own throwaway schema. Plain `npm test` skips these suites.

## Matchup page lineup lock
Rule is in `AGENTS.md` (Lineups). `lib/lineupLock.mjs` computes 1:00 PM Eastern on the scoring window's start date (`fantasy_weeks.start_date`; a save for an unknown window is refused); the `saveLineup` Server Action in `app/matchup/page.jsx` refuses every save after it (team lineups and proposals, Andrew and Sam included). The page shows the lock time and, once locked, the editor read-only. `/commissioner` uses its own lock, and that lock also refuses `/matchup`'s official team-lineup save and "Copy proposal to Team Lineup": both call `matchup_save_team_lineup` (`db/matchup-team-lineup-save.sql`), which takes the window lock, refuses a locked window and stamps the `created_at` version `/commissioner` checks. Proposals follow only the 1:00 PM rule. The Admin CSV import and `python/import_lineups.py` still write `fantasy_lineups` directly (sanctioned corrections). Tests: `tests/lineupLock.test.mjs`, `tests/matchup-actions.test.mjs`, `tests/matchup-team-lineup-save.test.mjs` (database suite).
