# Edit and add matchups on /commissioner

Status: Phase 1 built on branch `commissioner-matchups` (2026-12-07; Andrew skipped the plan check). SQL applied in Supabase; reviewed by Codex; review findings fixed (see below). Waiting for Andrew's approval to merge and push. Phase 2 not started. Builder: Claude. Reviewer: Codex.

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

**Phase 2:** matchup winners, and the expected tournament and playoff pairings that depend on them. Planned in `tasks/matchup-results.md` (supersedes the outline below).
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

## Review (Codex)

Reviewed 2026-12-07: Phase 1 on `commissioner-matchups`, HEAD `dc00f3e6d93ee37e51d7b167e97225df79812294`, diff `04e3816f..commissioner-matchups` (including `d2d07db8` and `dc00f3e6`). Confirmed requirements above and Andrew's review request govern this review; Phase 2 expectations are excluded. Assumed the eight-team league with members and PIN holders editing concurrently. Unrelated working-tree changes were excluded.

What this change does: Adds four matchup slots to `/commissioner`, prefills saved or fixed regular-season pairings, and saves both directions together through a service-role-only RPC. The save checks access, the permanent window lock and the previously loaded rows.

### Findings

1. **Bug — locking leaves unsaved matchups displayed as the official read-only pairings.** `app/commissioner/CommissionerClient.jsx:157` and `:310`.
   - Reproduce: Load saved AS-MB, change the second team to BJ without saving, then click **Lock week**. The refreshed data has the same matchup version, so the panel keeps its local slots and merely disables them. It displays locked AS-BJ while the database and lineup groups still contain AS-MB. The same stale display occurs when a rejected save returns `locked` and refreshes the page.
   - Verified in an isolated Chromium component probe: after switching `locked` to true with unchanged saved rows, the disabled second dropdown still had value `2`, although its saved value was `4`.
   - Suggested fix: When locked, render slots and the unpaired list from `matchups.pairs`, or reset the panel's local state when it becomes locked. Add a transition test with unsaved edits; the existing test only mounts an already-locked panel. This is a display bug; it does not bypass the database lock.

2. **Bug — saving matchups can silently discard unsaved lineup edits.** `app/commissioner/CommissionerClient.jsx:311` and `:315`.
   - Reproduce: Start with AS unpaired, edit its lineup without saving, then save an AS-MB matchup. The refresh moves AS from the unpaired grid into the paired grid. React unmounts its `TeamCard` and creates a new one from saved data, losing the unsaved players/game numbers and dirty indicator. Clearing a pairing causes the reverse problem. Team keys only preserve state within the same parent, so `key={id}` does not prevent this.
   - Verified in an isolated Chromium component probe: AS's first slot changed locally to `AS Player 18`; after supplying refreshed AS-MB pairings it reverted to saved `AS Player 01`.
   - Suggested fix: Keep all team cards under one stable parent while changing their order/group presentation, or keep per-team unsaved entries in the parent. Add a regression for pairing and unpairing a dirty team. The existing grid structure predates this branch, but the new matchup editor makes this loss reachable through a normal save on this page.

3. **Risk — the new transactional RPC has no executable database regression coverage.** `tests/commissioner-server.test.mjs:262`, `tests/commissioner-storage.test.mjs:61`.
   - Reproduce the coverage gap: run the server tests; conflict/locked outcomes are supplied by an RPC mock. Even when the disposable PostgreSQL test is enabled, it loads only `commissioner-lineups.sql`, never `commissioner-matchups.sql`. Removing the new SQL conflict comparison or lock call would therefore leave those tests green. Andrew's live save/clear check covers normal writes, but not competing saves or a lock racing with a save.
   - Suggested fix: Extend the existing disposable loopback PostgreSQL harness to load the matchup migration and assert both-direction replacement/clear, rollback on duplicate/self pairs, stale-version rejection and serialized save-versus-manual-lock/save-versus-save behavior. Keep these tests isolated from production. No SQL defect was established by inspection; this is a verification gap.

### Requested checks

1. **Access:** No finding. `saveMatchups` calls `commissionerAccess()` before `loadWindow` or an RPC. The loader also authorizes itself. Members and valid PIN sessions share the allowed path; an anonymous direct action call is rejected. The SQL revokes execution from PUBLIC, anon and authenticated and grants it only to service_role. No new route or authority outside the listed commissioner operations was found.
2. **SQL:** No functional finding by inspection. `commissioner_sync_lock` takes the same transaction-scoped advisory lock used by lineup saves and manual locks, checks persisted locks and records a due tip-off lock using the real clock. The matchup transaction retains that lock through the version comparison and delete/insert. The JSONB aggregation sorts numeric team IDs exactly as `savedVersion` does and defaults empty rows to `[]`. `UNION ALL` makes self-pairs insert the same primary key twice; repeated teams likewise violate the key, rolling back the replacement. Foreign keys reject unknown teams. SECURITY DEFINER has an explicit `public` search_path and restricted grants, matching the existing functions. This relies on the existing schema being trusted and on cooperating writers using the advisory lock; direct Admin/SQL writes are outside that protocol. See finding 3 for the untested race/rollback cases.
3. **Client input:** No finding. The action validates version shape and revalidates slots against server-loaded team IDs. Empty slots and an empty array are accepted; half-pairs, self-pairs, repeated/unknown teams and more than four slots are refused. The submitted version is compared to actual rows inside the transaction; supplying a different version cannot skip slot validation or the lock. Knowing the current version is not an access credential.
4. **UI:** Findings 1 and 2. Normal saves refresh saved pairings and regroup cards; conflicts retain the edits and display a status message instructing the user to reload. Native selects have distinct accessible labels and support keyboard use, and response messages use `role="status"`. No additional keyboard blocker was found by inspection. Actual screen-reader speech was not tested. Browser coverage currently does not exercise a matchup conflict or lock response.
5. **Existing operations:** Finding 2 affects unsaved lineup work. No other regression found in lineup saves, permanent locks, saved-data Excel/text exports or roster downloads. The existing isolated browser tests for lineup saves/lock transitions and Excel exports passed. Roster download code is unchanged; its live download was not exercised.

### Verification and verdict

- `npm test`: passed, 197 tests reported: 196 passed, 0 failed, 1 skipped. The skipped test requires `COMMISSIONER_TEST_DATABASE_URL` for disposable loopback PostgreSQL.
- `npm run build`: passed.
- Two additional browser probes ran against the actual component with mocked actions and refreshed server snapshots, confirming findings 1 and 2. They ran from memory with temporary bundle output outside the repository; no source or test files were changed.
- No mutation of reviewed source was performed because Andrew explicitly limited writes to this task file. No production database calls or writes were made during the review, and the server on port 3000 was left alone. Installed database grants and live SQL race behavior were not independently verified. Andrew reports that the migration has already been applied and the live saved/read-only/save/clear checks passed.

**Verdict: Not ready to merge. Fix bugs 1 and 2 first; add the focused database coverage in finding 3 before relying on the concurrency guarantees.**

## Fixes (Claude, 2026-12-07)
1. **Fixed.** The panel's key now includes the lock state, so locking (by button or by a refused save) rebuilds it from the saved pairings and drops unsaved edits. A refused locked save shows its message in the page status line. Test: "locking discards unsaved matchup edits and shows the saved pairings".
2. **Fixed.** All lineup cards and the "Not paired yet" heading now sit in one keyed list under one parent, so a team moving between paired and unpaired keeps its card and unsaved edits. Test: "pairing or unpairing a team keeps its unsaved lineup edits".
   Both new browser tests were confirmed to fail against the previous page and pass with the fix.
3. **Tests added, not run.** `tests/commissioner-storage.test.mjs` now loads `db/commissioner-matchups.sql` and covers both-direction replace and clear, an unknown window, rollback on a repeated team or self pair, a stale version, two simultaneous saves (one winner) and a manual lock committed while a save waits. This machine has no local PostgreSQL, so the suite still skips them; run with `COMMISSIONER_TEST_DATABASE_URL` set to a disposable loopback database.

`npm test`: 199 tests, 198 passed, 0 failed, 1 skipped (the PostgreSQL suite). `npm run build`: passed.
