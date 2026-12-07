# Matchup results and expected pairings (Phase 2 of commissioner matchups)

Status: draft plan, 2026-12-07. Waiting for Codex's plan check and Andrew's answers to the open questions. Builder: Claude. Reviewer: Codex.
Phase 1 (the editable matchup list) is merged: `tasks/commissioner-matchups.md`.

## Goal
The app decides each matchup's winner from the saved lineups and box scores, lets Andrew and Sam override or reopen a result, and uses the results to prefill the next window's expected matchups on `/commissioner`:
- Christmas Tournament rounds 2-7 from the confirmed double-elimination bracket (AGENTS.md, 2026 calendar).
- Week 15 from regular-season standings (1v8, 2v7, 3v6, 4v5).
- Playoffs week 1 (league Week 16) 1v4, 2v3 from standings after Week 15; playoffs week 2 (Week 17) W1vW2 and L1vL2.

This also closes the AGENTS.md "Matchup winners" item (`lib/matchupDecision.mjs` is tested but unused).

## What exists today
- Points per slot come from the database: `fantasy_lineup_details` (one team) and `fantasy_lineup_scores` (all teams: starter, T1, T2 totals) in `db/live-scoring.sql`. A blank game uses `fantasy_default_game`: the first game the player actually played in the window, else his next game not yet final.
- Neither function says whether a slot is **finished**, which `decideMatchup` needs.
- Nothing stores results. Matchups are in `fantasy_matchups` (both directions).
- Check against real data: the app's Round 1 scores (AS 77-67 BJ, MB 93-72 SL, John B 91-63 DD, Len 82-78 Brandon) give exactly the Round 2 pairings entered by hand, so the bracket mapping and the G1-G4 numbering hold.

## How we will know it works
- For any window, `/commissioner` shows each matchup's status: decided (winner, how: starters, T1 or T2, or manual), waiting (on starters, T1 or T2), or needs review (tied through T2).
- Andrew or Sam can set a winner or reopen a decided result; the expected pairings change accordingly.
- With Round 1 decided, the Round 2 panel's expected pairings equal AS-MB, BJ-SL, John B-Len, DD-Brandon (a test using the real scores above).
- Expected slots whose feeder result is not decided stay blank with "Waiting on AS vs MB".
- Saved pairings always win over expected ones; expected ones are a prefill, never written until "Save matchups".
- Standings: `(OW + W) - L`, then OW, then season starting-five points; Christmas results never count.
- Tests cover: slot completeness, every bracket round including Round 7 only when the losers-bracket team wins Round 6, the crossover in Round 3, standings order and ties, playoff seeding, overrides and reopen, and access.

## Design
1. **Window results in SQL:** `fantasy_window_results(season, season_type, week)` returns per team: starter, T1 and T2 points, and whether starters, T1 and T2 are complete. A slot is complete when its game is final (or cancelled/postponed) and either a game was specified, the player played, or he has no later unfinished game in the window. A slot with no game at all is complete (0 points) once the window has ended. Built from the same joins as `fantasy_lineup_details`, so points match the scoreboard.
2. **Decisions in JS:** `lib/matchupResults.mjs` pairs the rows with `fantasy_matchups` and calls `decideMatchup` / `resolveMatchup`. OW per window: highest starting-five score among all eight teams, once all eight are complete.
3. **Stored results:** table `fantasy_matchup_results` (window, team, opponent, winner, decided_by: starters, t1, t2 or manual, decided_at, scores at decision time). A decided matchup is recorded once; later stat corrections do not flip it silently. Andrew or Sam can override (set a winner) or reopen (delete the record, then it recomputes). Recording happens on commissioner page load and through `commissioner_sync_all_locks`-style scheduled SQL, never on public page visits.
4. **Bracket:** `lib/bracket.mjs` maps rounds 1-6 (and 7) from results by game identity (G1-G4, then winners and losers of each), with the Round 3 crossover. If a round's saved pairings differ from the bracket (manual edits), the feeder lookup fails and the slot stays blank for manual entry.
5. **Standings:** `lib/standings.mjs` from regular-season results only, used for Week 15 and the playoffs.
6. **Panel:** the `expectedMatchups` source gains `bracket`, `standings` and `playoffs`. The panel shows the reason for each blank slot. A results section lists the window's matchups with status and member-only override and reopen buttons.
7. **Current matchup:** feed real tournament losses into `chooseCurrentMatchup` (AS is alive with fewer than two losses), which today has no result source.

## Steps
1. `db/matchup-results.sql`: the results function, the results table (RLS on, service role only) and save, override and reopen functions under the window's advisory lock. Database tests in `tests/commissioner-storage.test.mjs`.
2. `lib/matchupResults.mjs`, `lib/bracket.mjs`, `lib/standings.mjs` with unit tests (real Round 1 scores as a fixture).
3. `lib/commissionerData.js`: load results and prior rounds; `expectedMatchups` uses them.
4. `app/commissioner/actions.js`: `overrideResult`, `reopenResult` (access per open question 2).
5. `CommissionerClient.jsx`: the results list and the blank-slot reasons.
6. Docs: AGENTS.md (remove "Matchup winners" from Still to build), `docs/season.md`.
7. `npm test`, `npm run build`, feature branch `matchup-results`.

## Open questions (Andrew)
1. **When is a slot finished?** Proposal in Design 1. In particular: a player whose team has no game left (injured, did not play every game) scores 0 once his last game in the window is final.
2. **Who can override or reopen a result?** AGENTS.md says Andrew or Sam. Should PIN holders also be able to, as with matchups?
3. **OW tie:** if two or more teams tie for the highest starting five, does each get an OW, or none, or decided by T1?
4. **Standings tie** after `(OW + W) - L`, OW and season points: head-to-head, T1 totals, or Andrew decides?
5. **Stat corrections:** recording a result once it is decided (recommended) versus always recomputing. Recording means a late ESPN correction needs a manual reopen.
6. **Where to show results:** only on `/commissioner` for now, with the Christmas and Regular Season pages (next project) reading the same table later?

## Out of scope
The Christmas Tournament and Regular Season pages themselves; changing how points are counted; lineup lock rules.
