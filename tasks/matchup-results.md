# Matchup results and expected pairings (Phase 2 of commissioner matchups)

Status: plan, 2026-12-07. Andrew answered the open questions (see Confirmed); waiting for Codex's plan check. Builder: Claude. Reviewer: Codex.
Phase 1 (the editable matchup list) is merged: `tasks/commissioner-matchups.md`.

## Goal
The app decides each matchup's winner from the saved lineups and box scores, freezes results when the window ends, lets Andrew and Sam override or reopen a result, and uses the results to prefill the next window's **suggested** matchups on `/commissioner`, where the commissioner can still edit them:
- Christmas Tournament rounds 2-7 from the confirmed double-elimination bracket (AGENTS.md, 2026 calendar).
- Week 15 from regular-season standings (1v8, 2v7, 3v6, 4v5).
- Playoffs week 1 (league Week 16) 1v4, 2v3 from standings after Week 15; playoffs week 2 (Week 17) W1vW2 and L1vL2.

This also closes the AGENTS.md "Matchup winners" item (`lib/matchupDecision.mjs` is tested but unused).

## Confirmed by Andrew (2026-12-07)
1. Slot completion as proposed in Design 1.
2. Only Andrew and Sam (members) can override or reopen a result. PIN holders cannot.
3. OW tie: every tied team gets an OW.
4. Standings order: `(OW + W) - L`, then OW, then season starting-five points, then head-to-head, then season T1 totals, then season T2 totals, then a randomly drawn week's starting-five score.
5. Results lock at the end of the week. Points scored or corrected after the window ends never count. Only a member override changes a locked result.
6. Results mainly show on the new member-only pages (Christmas Tournament and Regular Season, the next project). `/commissioner` shows the suggested matchups for the week, editable.

## What exists today
- Points per slot come from the database: `fantasy_lineup_details` (one team) and `fantasy_lineup_scores` (all teams: starter, T1, T2 totals) in `db/live-scoring.sql`. A blank game uses `fantasy_default_game`: the first game the player actually played in the window, else his next game not yet final.
- Neither function says whether a slot is **finished**, which `decideMatchup` needs.
- Nothing stores results. Matchups are in `fantasy_matchups` (both directions).
- Check against real data: the app's Round 1 scores (AS 77-67 BJ, MB 93-72 SL, John B 91-63 DD, Len 82-78 Brandon) give exactly the Round 2 pairings entered by hand, so the bracket mapping and the G1-G4 numbering hold.

## How we will know it works
- `/commissioner` opens each window with suggested matchups, labelled "Suggested, not saved", and the commissioner can change them before saving. It shows no results list and no override controls.
- A member-only results list (Admin → Weeks until the new pages exist) shows each matchup's status: decided (winner; by starters, T1, T2 or manual), waiting (on starters, T1 or T2), or needs review (tied through T2). Andrew or Sam can set a winner or reopen a result there; suggestions change accordingly.
- After the window's end date (Eastern), the stored result does not change when `player_games` changes (test).
- With Round 1 decided, the Round 2 panel's expected pairings equal AS-MB, BJ-SL, John B-Len, DD-Brandon (a test using the real scores above).
- Expected slots whose feeder result is not decided stay blank with "Waiting on AS vs MB".
- Saved pairings always win over expected ones; expected ones are a prefill, never written until "Save matchups".
- Standings: `(OW + W) - L`, then OW, then season starting-five points; Christmas results never count.
- Tests cover: slot completeness, every bracket round including Round 7 only when the losers-bracket team wins Round 6, the crossover in Round 3, standings order and ties, playoff seeding, overrides and reopen, and access.

## Design
1. **Window results in SQL:** `fantasy_window_results(season, season_type, week)` returns per team: starter, T1 and T2 points, and whether starters, T1 and T2 are complete. A slot is complete when its game is final (or cancelled/postponed) and either a game was specified, the player played, or he has no later unfinished game in the window. A slot with no game at all is complete (0 points) once the window has ended. Built from the same joins as `fantasy_lineup_details`, so points match the scoreboard.
2. **Decisions in JS:** `lib/matchupResults.mjs` pairs the rows with `fantasy_matchups` and calls `decideMatchup` / `resolveMatchup`. OW per window: highest starting-five score among all eight teams, once all eight are complete.
3. **Stored results:** table `fantasy_matchup_results` (window, team, opponent, starter/T1/T2 points, winner, decided_by: starters, t1, t2 or manual, frozen_at). Before the window ends, results are computed live (a decided matchup can already drive suggestions). When the window's end date has passed in Eastern time, the next recording run freezes every matchup's scores and result; frozen rows never recompute. A matchup still tied through T2 is frozen as "needs review". Andrew or Sam can override (set a winner, `decided_by = manual`) or reopen (recompute from the frozen scores, not from new stats). Recording runs from a scheduled SQL function (like `commissioner_sync_all_locks`) and on member and commissioner page loads, never on public page visits.
   Open detail for the plan check: a game that tips on the last day and ends after midnight Eastern still counts (its tip day is in the window); freeze once the end date has passed and every game in the window is final or cancelled, or 24 hours after the end date at the latest.
4. **Bracket:** `lib/bracket.mjs` maps rounds 1-6 (and 7) from results by game identity (G1-G4, then winners and losers of each), with the Round 3 crossover. If a round's saved pairings differ from the bracket (manual edits), the feeder lookup fails and the slot stays blank for manual entry.
5. **Standings:** `lib/standings.mjs` from frozen regular-season results only, used for Week 15 and the playoffs. Ties in order: OW, season starting-five points, head-to-head, season T1 totals, season T2 totals, then a random week. Proposals for the plan check: head-to-head among three or more tied teams uses wins in games between the tied teams; the random week is drawn once per tie with a stored seed so the order never changes on reload, and the panel names the week used.
6. **Commissioner panel:** the `expectedMatchups` source gains `bracket`, `standings` and `playoffs`, shown as "Suggested, not saved". Each blank slot shows its reason. No results or override controls on this page.
7. **Member results list:** a section in Admin → Weeks (member-only) with each matchup's result and override and reopen buttons, until the Christmas and Regular Season pages replace it.
8. **Current matchup:** feed real tournament losses into `chooseCurrentMatchup` (AS is alive with fewer than two losses), which today has no result source.

## Steps
1. `db/matchup-results.sql`: the results function, the results table (RLS on, service role only) and save, override and reopen functions under the window's advisory lock. Database tests in `tests/commissioner-storage.test.mjs`.
2. `lib/matchupResults.mjs`, `lib/bracket.mjs`, `lib/standings.mjs` with unit tests (real Round 1 scores as a fixture).
3. `lib/commissionerData.js`: load results and prior rounds; `expectedMatchups` uses them.
4. Member-only Server Actions `overrideResult` and `reopenResult` (check `currentMember()`, never `commissionerAccess()`), with a test that a PIN session is refused.
5. `CommissionerClient.jsx`: "Suggested" wording and blank-slot reasons. Admin → Weeks: the results list.
6. Docs: AGENTS.md (remove "Matchup winners" from Still to build), `docs/season.md`.
7. `npm test`, `npm run build`, feature branch `matchup-results`.

## Open questions
None from Andrew. The two proposals marked for the plan check (freeze timing, head-to-head with three or more teams and the random-week draw) need confirming.

## Out of scope
The Christmas Tournament and Regular Season pages themselves; changing how points are counted; lineup lock rules.
