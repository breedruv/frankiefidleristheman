# Edit and add matchups on /commissioner

Status: Phase 1 built on branch `commissioner-matchups` (2026-12-07; Andrew skipped the plan check). Needs `db/commissioner-matchups.sql` run in Supabase, then review by Codex. Phase 2 not started. Builder: Claude. Reviewer: Codex.

## Goal
Pairings for a scoring window can be set or changed on `/commissioner`, prefilled with the matchups the league rules expect. Today that takes SQL (Christmas Round 2 was entered that way on 2026-12-07).

## Confirmed by Andrew (2026-12-07)
- PIN holders as well as members may edit matchups on `/commissioner`.
- Matchups can **not** be changed on `/commissioner` once the window is locked (back end only, like lineups).
- A window may have unpaired teams (later tournament rounds, the final playoff week).
- UI: a list at the top of the page with **4 slots**, each two team dropdowns, prefilled with the expected matchups.
- Expected matchups:
  - Christmas Tournament: double-elimination bracket logic (mapping below, to confirm).
  - Week 15: seeded from season standings, 1v8, 2v7, 3v6, 4v5.
  - Week 16 (`playoffs` week 1): 1v4, 2v3, single elimination.
  - Week 17 (`playoffs` week 2): championship (W1 v W2) and 3rd place (L1 v L2).
  - Regular Weeks 1-14: the fixed pairings in `lib/regularSeasonSchedule.mjs`.

## How we will know it works
- The panel shows the saved pairings; when a window has none saved, it shows the expected ones, marked "Expected, not saved".
- When a prior result is not decided yet, the affected slot stays blank with the reason ("waiting on AS vs MB").
- Saving replaces the window's rows in one database call (both sides of each pair), all or nothing; empty slots are allowed.
- The server rejects a team used twice, a team paired with itself, an unknown team or window, a locked window, or no access.
- Tests: bracket mapping for every round (including Round 7 only when the losers-bracket team wins Round 6), seeding, validation and the access check.

## Double-elimination mapping (8 teams, confirmed by Andrew 2026-12-07)
Round 1 games by team number: G1 = 1v2, G2 = 3v4, G3 = 5v6, G4 = 7v8.
| Round | Games |
|---|---|
| 2 | Winners: W(G1) v W(G2), W(G3) v W(G4). Losers: L(G1) v L(G2), L(G3) v L(G4). |
| 3 | Winners final: the two Round 2 winners-bracket winners. Losers: each Round 2 losers-bracket winner v a Round 2 winners-bracket loser, crossed (W of L(G1)vL(G2) plays the loser of W(G3)vW(G4)), so no rematch. |
| 4 | Losers: the two Round 3 losers-bracket winners. |
| 5 | Losers final: the winners-final loser v the Round 4 winner. |
| 6 | Final: winners-final winner v Round 5 winner. |
| 7 | Only if the Round 5 winner wins Round 6: rematch. |
Round 2 as entered (AS-MB, BJ-SL, John B-Len, DD-Brandon) matches this table.

## Phases
**Phase 1, now (Round 3 starts Dec. 14):** the 4-slot editable panel, save, lock and access rules. Prefill from saved pairings, then from the fixed regular-season schedule. No result logic yet.

**Phase 2:** matchup winners, and the expected tournament and playoff pairings that depend on them.
1. Compute each window's starter, T1 and T2 totals per team from saved lineups and box scores (reuse the scoreboard scoring), then `decideMatchup`.
2. Table `fantasy_matchup_results` (window, team, winner, decided_by, override) so Andrew, Sam or a PIN holder can override or reopen a result.
3. `lib/bracket.mjs` (tournament mapping above) and `lib/standings.mjs` (`(OW + W) - L`, then OW, then season points) to produce the expected pairings.
4. The same results feed the Christmas and Regular Season pages later.

## Steps (Phase 1)
1. `lib/matchupRules.mjs`: `validatePairings(slots, teamIds)` returns the errors and the rows to write. Tests.
2. Supabase function `commissioner_save_matchups(p_season, p_season_type, p_week, p_pairs jsonb)`: under the window lock, refuse if locked (after `commissioner_sync_lock`), delete the window's rows and insert the new ones. Migration plus the backup schema update.
3. `app/commissioner/actions.js`: `saveMatchups`, which checks `commissionerAccess()` itself and re-validates.
4. `CommissionerClient.jsx`: the panel at the top; read-only when locked.
5. Update `AGENTS.md` (what the PIN allows) and `docs/season.md`.
6. `npm test`, `npm run build`, commit on a feature branch.

## Open questions
1. Is the Round 1 pairing (1v2, 3v4, 5v6, 7v8 by team number) fixed every year?
2. Admin → Weeks keeps its one-sided form for now (suggestion: remove it after Phase 1).
