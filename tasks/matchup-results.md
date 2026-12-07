# Matchup results and suggested pairings (Phase 2 of commissioner matchups)

Status: slice A built on branch `matchup-results` (2026-12-07), waiting for Codex's review. Slices B and C not started. Builder: Claude. Reviewer: Codex.
Phase 1 (the editable matchup list) is merged: `tasks/commissioner-matchups.md`.

## Goal
The app decides each matchup's winner from the saved lineups and box scores, freezes results when the window ends, lets Andrew and Sam override or reopen a result, and uses the results to prefill the next window's **suggested** matchups on `/commissioner`, where the commissioner can still edit them:
- Christmas Tournament rounds 2-7 from the confirmed double-elimination bracket (AGENTS.md, 2026 calendar).
- Week 15 from standings after regular Weeks 1-14 (1v8, 2v7, 3v6, 4v5).
- Playoffs week 1 (league Week 16) 1v4, 2v3 from standings after Weeks 1-15; playoffs week 2 (Week 17) W1vW2 and L1vL2.

This also closes the AGENTS.md "Matchup winners" item (`lib/matchupDecision.mjs` is tested but unused).

## Confirmed by Andrew (2026-12-07)
1. Slot completion as in Design A1.
2. Only Andrew and Sam (members) can override or reopen a result. PIN holders cannot.
3. OW tie: every tied team gets an OW.
4. Standings order: `(OW + W) - L`, then OW, then season starting-five points, then head-to-head, then season T1 totals, then season T2 totals, then a randomly drawn week's starting-five score.
5. Results lock at the end of the week. Points scored or corrected after that never count. Only a member override changes a locked result.
6. Results mainly show on the new member-only pages (Christmas Tournament and Regular Season, the next project). `/commissioner` shows the suggested matchups for the week, editable.
7. Freeze at 6:00 AM ET the day after the end date. Last-day games count in full; corrections before 6 AM count, nothing after.
8. Head-to-head among three or more tied teams: winning percentage in games among only the tied teams; teams still tied move on to season T1 totals (no restart).
9. Random week: drawn from the regular weeks counted for that seeding (1-14 for Week 15, 1-15 for the playoffs), redrawn from the rest only if it also ties, kept once drawn.
10. A missing lineup or box score at the freeze: "needs review", no automatic winner; Andrew or Sam decides.

## What exists today
- Points per slot come from the database: `fantasy_lineup_details` (one team) and `fantasy_lineup_scores` (all teams) in `db/live-scoring.sql`. A blank game uses `fantasy_default_game`, which picks, in order: the first game the player actually played in the window; otherwise his earliest unfinished game; otherwise his earliest final, cancelled or postponed game. "Played" means minutes, or any points, FGA, FTA, rebounds, assists or fouls.
- Nothing says whether a slot is finished, and nothing stores results.
- The PC collector fills in missing final stats daily at 4 AM ET (`docs/collector.md`). pg_cron is available in Supabase but not enabled.
- Real data check: the app's Round 1 scores (AS 77-67 BJ, MB 93-72 SL, John B 91-63 DD, Len 82-78 Brandon) give exactly the Round 2 pairings entered by hand.

## Build in three slices
Each slice gets its own branch, tests, Codex review and Andrew's merge approval. Round 2 ends Dec. 13, so slice A should be live before then.

### Slice A: results, freezing and member overrides
**A1. Slot state (SQL).** A function returns, per configured team and slot of a window: player, the game used (same rules and filters as `fantasy_default_game`, reusing its played test and Eastern-day and exhibition filters), points, and a state:
| State | When |
|---|---|
| `final` | The counting game is final, and either a game was specified, the player played, or he has no unfinished game left in the window. |
| `waiting` | The game is not final, or the default game was a DNP and another eligible game is still unfinished. |
| `no_game` | No eligible game in the window: complete with 0 once the window has ended, otherwise waiting. |
| `stale` | A specified game is no longer in the window (moved or renumbered): needs review, never silently replaced by the default game. |
| `missing` | No saved lineup or an empty slot, or a final game with no box score row for the player's team: needs review. |
Postponed or cancelled games count as finished with 0 only when they are the specified game; for a blank game, a postponed game rescheduled inside the window is simply a later game. Starters (exactly five), T1 and T2 are summed and judged separately. A zero-point player who played is `final`, not a DNP.

**A2. One decision implementation, in SQL.** The freeze must run without the PC or a page visit, so the decision is written in SQL (starters, then T1, then T2, else review; OW to every team tied for the top starting five once all eight are final). Parity tests run the same fixtures through SQL and `lib/matchupDecision.mjs`, so the app and the database always agree. Statuses: `waiting`, `decided`, `review` (tied through T2, or any `stale` or `missing` input), and a separate member override.

**A3. Tables.**
- `fantasy_team_window_scores`: one row per configured team per window: starter, T1 and T2 points, slot states, the lineup player and game IDs used, `captured_at`, and `frozen_at` (null while live).
- `fantasy_matchup_results`: one row per matchup (lower team ID first; both directions are never stored twice): the two teams, computed status, computed winner, decided_by (starters, t1 or t2), override winner, override by (member name from the server), override time, a version number, and `frozen_at`. A check constraint keeps winners inside the pair.
- `fantasy_results_runs`: each recording run with time and outcome, so an overdue or failed freeze is visible.
- RLS on with no policies; functions are SECURITY DEFINER with `search_path = public`, execute revoked from PUBLIC, anon and authenticated, and granted to service_role.

**A4. Recording and freezing (pg_cron, every 15 minutes).** `record_matchup_results()`:
- For every window not yet frozen whose start date has arrived: capture current team scores and computed results (overwriting only live rows, in one statement so it reads one consistent snapshot).
- Freeze time (Confirmed 7): 6:00 AM ET the day after the window's end date, after the 4 AM final-stats backstop. Games that tip on the last day count in full; corrections made before the freeze count; nothing after it does.
- At or after the freeze time: freeze from the last capture taken at or before the freeze time. If that capture is more than an hour old (the job was down), or any input is still `waiting`, `stale` or `missing`, freeze those matchups as `review`; never freeze a partial live score as a win.
- Frozen rows are never recomputed. Overrides live in their own columns and the recorder never touches them.
- Each window is handled under the same advisory lock as commissioner saves and locks.
- Pairing changes: results are tied to the actual pair. If the window's saved pairings or lineups change after freezing (Admin form, importer, Matchup page or SQL), the stored result keeps its frozen inputs and is flagged `inputs changed` for member review; an old opponent's result is never attached to a new pair.
- Installing: enable pg_cron, then `cron.schedule('matchup-results', '*/15 * * * *', ...)`. Removing: `cron.unschedule('matchup-results')`; frozen rows stay.

**A5. Round 1 and other past windows.** Current tables cannot prove Round 1's values at its cutoff, so the first run does not auto-freeze windows that ended before deployment. Admin → Weeks shows them as "Needs confirmation" with today's computed scores; Andrew or Sam confirms (freezes) or overrides each.

**A6. Member override and reopen.** Server Actions in Admin → Weeks check `currentMember()` before any read or RPC (never `commissionerAccess()`). Override sets a winner from the pair; reopen clears the override and returns to the frozen computed result. Both send the version they loaded and are refused if it changed. A winner override changes W/L and advancement, never the starting-five score or OW.

**A7. Reads stay read-only.** Separate read functions (scores, results, standings) from writes (recording, confirming, overriding, drawing). Public pages and `chooseCurrentMatchup` only read. Test: the home page and scoreboard make no Supabase write, RPC write or network fetch.

**A8. Admin → Weeks results list.** Per window: each matchup's status (waiting on starters, T1 or T2; decided by starters, T1, T2 or manual; review with the reason), frozen or live, override and reopen buttons, and the last recording run.

### Slice B: Christmas bracket suggestions and the current matchup
- `lib/bracket.mjs`: semantic game IDs with feeders: `R1-G1..G4`; Round 2 `W2-A` (W G1 v W G2), `W2-B` (W G3 v W G4), `L2-A` (L G1 v L G2), `L2-B` (L G3 v L G4); Round 3 `W3` (winners final), `L3-A` (W L2-A v L W2-B), `L3-B` (W L2-B v L W2-A); `L4`; `L5` (L W3 v W L4); `F6` (W W3 v W L5); `F7` only if W L5 wins F6.
- Saved pairs are matched to these IDs as unordered team pairs. A slot is suggested only when its feeders are decided; otherwise it is blank with the reason ("Waiting on AS vs MB", "Needs review: BJ vs SL", "Round 2 pairing differs from the bracket"). Other slots are unaffected.
- A changed feeder result never rewrites a saved later pairing; it flags it for member review.
- Round 7 is `waiting`, `needed` or `not needed`. A not-needed Round 7 is skipped by the current-matchup choice; calendar rows are never deleted.
- `chooseCurrentMatchup` gets AS's real tournament losses (read-only) and handles idle rounds, the end of the tournament and the move to regular season and playoffs.
- Tests: the real Round 1 fixture, every round, both Round 6 outcomes, Round 6 in review, idle teams.

### Slice C: standings, draws, Week 15 and playoffs
- `lib/standings.mjs` from frozen regular-season results only: W/L once per matchup, OW once per team per window, starter, T1 and T2 season totals. Christmas and playoffs never count in any standings metric, draw or seed.
- Week 15 suggestions need Weeks 1-14 all frozen with no open review; playoffs week 1 needs Weeks 1-15; playoffs week 2 needs the two week 1 results (W1/L1 by the 1v4 game, W2/L2 by the 2v3 game). Otherwise blank with the reason.
- Tiebreakers in the confirmed order, with head-to-head and the draw as in Confirmed 8 and 9.
- The draw is created only by the scheduled job or a member action, never by a read, stored with season, purpose (Week 15 or playoffs), the tied teams and the drawn week.
- Tests: a Week 15 result that changes fourth place, a Christmas and regular window in the same dates with different lineups and winners, three-way ties, a residual tie, reloads and shuffled input.

## Verification for every slice
- `npm test` and `npm run build`.
- Database tests in `tests/commissioner-storage.test.mjs` against a disposable local PostgreSQL. They skip without one, so each slice's handoff states whether they ran. This machine has none: install PostgreSQL locally before slice A is called done, or Codex runs them.
- Deployment order: additive SQL migration, then the app, then confirming past windows, then enabling the pg_cron job. Rollback: unschedule the job and revert the app; frozen results and draws stay.

## Questions for Andrew
None. Answered 2026-12-07 (Confirmed 7-10).

## Out of scope
The Christmas Tournament and Regular Season pages themselves; changing how points are counted; lineup lock rules.

## Response to the plan check (Claude, 2026-12-07)
Findings 1 to A1; 2 to Confirmed 7 and A4; 3 to A4 (15-minute captures, freeze from the last capture before the cutoff, late freeze goes to review) and A5; 4 to A2; 5 to A4 (pairing and lineup changes after freezing); 6 to A3 and A6; 7 to slice B; 8 to slice B; 9 to A3 and slice C; 10 to Confirmed 8-10 and slice C; 11 to A7; 12 to the slices and the verification section.

## Slice A build notes (Claude, 2026-12-07)
- SQL: `db/matchup-results.sql` (tables, `fantasy_slot_states`, `fantasy_decide_matchup`, capture, freeze, change flags, `record_matchup_results`, `results_confirm_window`, `results_set_override`). Not run in Supabase yet.
- JS: `lib/matchupResults.mjs` (decision mirror, effective result, labels), `lib/resultsData.js` (member-only, read-only loader), `app/admin/weeks/resultsActions.js` (member-only override, reopen, confirm), `app/admin/weeks/ResultsSection.jsx` (results list; shows a setup message until the SQL is run).
- Tests: `tests/matchupResults.test.mjs` (decisions, overrides, labels, member-only actions), `tests/matchup-results-storage.test.mjs` (slot states, SQL/JS parity, capture, OW ties, freeze, late freeze, needs confirmation with the real Round 1 scores, changes after freeze, overrides, concurrent overrides), and the Admin results actions added to `tests/commissioner-authorization.test.mjs`.
- Local PostgreSQL 17 installed (portable, no admin, no service) and `npm run test:db` added. This also ran `tests/commissioner-storage.test.mjs` for the first time; it needed a one-line fix (`pg` is CommonJS) and then passed, including Phase 1's matchup save.
- Results: `npm run test:db` 227 passed, 0 failed, 0 skipped. `npm run build` passed. Admin → Weeks checked on localhost: it loads and the results section shows the setup message.
- Decisions made while building: a member confirming a past window freezes it from that moment's data; an override is allowed on live and frozen results; a pairing removed before the freeze drops its result (and any override on it); a pairing made after the freeze gets a "Paired after the freeze" review row. Public pages are unchanged in this slice, so A7's public no-write test moves to slice B, where the first public reader is added.
- Deploy order once approved: run the SQL in Supabase, deploy the app, confirm or override Round 1 (and any other ended window) in Admin → Weeks, then enable pg_cron and schedule the recorder before Round 2 freezes on Dec. 14 at 6:00 AM ET.

## Plan check (Codex)

Checked 2026-12-07 against the current AGENTS.md, the Phase 1 handoff and merged implementation, scoring SQL, commissioner locks/actions/loaders, Admin Weeks, current-matchup selection, fixed pairings and the imported calendar. This is a plan check only: no implementation, test run, production database access or dev-server changes. Andrew's confirmed answers are settled. Findings below identify conflicts, missing contracts and operational risks, not alternative league rules.

### 1. Slot completion and game selection

**No finding on the confirmed normal-case rule.** Design 1 can match `fantasy_default_game`: a default-game DNP must wait while another eligible game remains unfinished; a later game actually played becomes the counting game; a specified game can finish with zero without waiting for another game; no scheduled game becomes a completed zero after the window ends. Do not change those decisions. Specify these implementation details and edge cases:

1. **Gap — distinguish the selected game, a missing lineup and missing data.** Where: Design 1; `db/live-scoring.sql` (`fantasy_default_game`, `fantasy_lineup_details`, `fantasy_lineup_scores`); `lib/lineupRules.mjs:43`.
   Scenario: all college games are final and the player DNP'd throughout. The default selector still returns a terminal game, rather than NULL. Conversely, an absent lineup produces no scoring row at all. Treating both as a missing game/zero can manufacture a complete five-player lineup and award a win or OW. The played predicate also includes minutes and non-scoring stats, so a zero-point player who played must not be treated as a DNP.
   Suggested plan change: document the selector's complete precedence (played, otherwise unfinished, otherwise earliest terminal game), reuse its exact played predicate and Eastern-day/exhibition filters, and aggregate exactly five starter slots separately from T1/T2. Keep absent lineups/null players and unverified missing box scores distinguishable from a legitimate DNP/no-game zero; specify review behavior. Resolve a specified game from the saved `*_game_id`, not by renumbering the current schedule. A specified game moved outside the window must be identified as stale rather than silently changed to the default game or scored outside the window. Add a status table for final, postponed, cancelled, scheduled and unknown status, including a postponed game later rescheduled within/outside the window.

### 2. Freeze timing, execution and lineup edits

2. **Gap/conflict — midnight cutoff and the proposed late-game grace period are different rules.** Where: Confirmed 5; Design 3 and its open detail; acceptance criterion about changes after the end date.
   Scenario: a Dec. 13 game tips at 11 PM ET and scores its winning points at 12:30 AM Dec. 14. Confirmed 5 says points scored after the window ends never count; the proposed grace period counts the whole game. A correction to a completed afternoon game during that grace period would also be included by a fresh scoring query. Tip-day eligibility alone cannot settle the acceptance cutoff.
   Suggested plan change: Andrew must settle this conflict explicitly. Define the eligibility boundary as the next Eastern midnight after `end_date`, separately define when the snapshot is sealed, and state whether the grace period accepts only original final statistics for eligible late games or also corrections. Define the exact 24-hour deadline and whether readiness examines relevant lineup games/remaining default candidates, rather than every college game in the database. Postponed games must not cause an accidental indefinite wait.

3. **Risk — a delayed first run cannot recover the score at the cutoff from overwritten tables.** Where: Design 3, Steps 1; `scripts/collector.mjs:135`; `docs/collector.md` (4 AM stats backstop); `lib/liveStats.js:137`.
   Scenario: nobody opens a private page and the recorder is down until Tuesday. Monday's ingest has overwritten Sunday's totals; freezing those current totals Tuesday includes changes made after the accepted cutoff. Testing only that already-frozen rows stay unchanged misses this failure. Even a healthy periodic job can run several minutes after the cutoff.
   Suggested plan change: choose one scheduled owner, cadence and installation/removal procedure. A DB-only pg_cron job is a reasonable proposal because it can operate when the collector PC is down; document it as a new job, not something existing lock/watchdog jobs already do. Store accepted score versions/snapshots before they can be overwritten, or define an explicit ingestion/finalization protocol that preserves the accepted values. Distinguish effective cutoff from actual `frozen_at`; record the last successful run and expose overdue/failed freezes. Define startup catch-up and historical Round 1 backfill as member-reviewed initialization, since current tables cannot prove past cutoff values. An outage must not silently accept newer data or produce a final zero.

4. **Gap — the SQL recording job has no path to the JS decision implementation.** Where: Designs 2-3; Steps 1-2.
   Scenario: pg_cron invokes the proposed SQL recorder after midnight, but `decideMatchup` and `resolveMatchup` exist only in JS. The plan does not say who supplies or verifies the decision written by that SQL function.
   Suggested plan change: choose the execution contract before building: either a scheduled trusted JS worker reads a consistent server snapshot, decides and saves with a checked version, or SQL computes the persisted decision with parity tests against the JS helper. Specify atomic window/team snapshots, idempotent recording and a status/complete-fields contract for pending, decided, review and manual states. A deadline reached with incomplete data must preserve that uncertainty rather than freeze a live partial score as a final result. Reopening frozen results needs frozen completeness/state as well as frozen point totals.

5. **Risk — the commissioner lock does not serialize all authorized lineup/pairing changes.** Where: Design 3, Step 1; `db/commissioner-lineups.sql:65`; `app/matchup/page.jsx:84`; `python/import_lineups.py:413`; `app/admin/weeks/page.jsx:145` and `:171`.
   Scenario: an admin imports a correction while the recorder freezes a window. The importer synchronizes due commissioner locks and then upserts separately; the Matchup page and Admin pairing forms also write directly. They do not participate in the proposed result transaction's advisory lock. After freezing, another permitted edit must not alter the stored result or its opponent merely because a reader rejoins current rows.
   Suggested plan change: explicitly distinguish lineup-entry lock from result freeze. Admin edits before the accepted result cutoff affect computation; edits afterward do not silently replace frozen inputs. Preserve lineup IDs, chosen games, pair identity and scores used for the snapshot. Decide how participating writes acquire the same window lock or are guarded by database enforcement/version checks; calling `commissioner_sync_all_locks` alone is insufficient. Keep after-lock admin correction rights intact. Define stale-result handling for edited pairings, including the existing one-sided Admin form; do not attach an old opponent's win to a new pairing.

### 3. Member-only overrides and reopen

**No finding on the proposed access boundary.** Step 4 correctly uses `currentMember()` rather than `commissionerAccess()`, matching existing Admin actions. A direct call must check membership before reads or RPCs, including when sent through the proxy's exact `/commissioner` allowance. Keep result mutation RPCs service-role-only, explicitly revoke PUBLIC/anon/authenticated execution, use a trusted search_path, and derive actor identity on the server. Test anonymous and valid-PIN direct calls, allowed Andrew/Sam calls and invalid winners. Hiding buttons is not the access check.

6. **Gap — override/reopen persistence and concurrent edits are unspecified.** Where: Design 3; Step 4; `lib/matchupDecision.mjs:35`.
   Scenario: Sam overrides a result while Andrew has an older result open and clicks Reopen; the stale action silently erases Sam's decision. Before freeze, a later recording run could likewise replace an override unless it is stored separately from the computed outcome. Recompute-only reopen immediately decides an unequal frozen score again; it does not hold advancement pending.
   Suggested plan change: retain the computed snapshot and a separate override, actor/time and expected result version. Override/reopen and recording must serialize, reject stale versions and preserve an override until a member explicitly clears it. Define reopen as clearing the override and re-running the decision on frozen inputs, consistent with this plan/helper; if a hold-for-review operation is intended, name and specify it separately. A winner override changes W/L and advancement, not the starting-five score or OW. No question about who is authorized remains.

### 4. Bracket identities, review and Round 7

**No finding on G1-G4 numbering, the confirmed crossover or the supplied Round 1 fixture.** The real winners produce the saved Round 2 pairings. Preserve that fixture.

7. **Gap — game identity and invalidated dependencies need a concrete contract.** Where: Design 4; `lib/matchupRules.mjs:15` and `:50`; Design 3's table.
   Scenario: `pairsFromRows` sorts by team ID, so a later round's first displayed pair is not necessarily its winners-bracket game. A commissioner saves a different pairing, or a member changes a feeder winner after the next round's pairing is already saved. Looking up games by slot order, winner alone or current opponent can route the wrong team onward; overwriting the next pairing would violate saved-pairing precedence.
   Suggested plan change: define stable semantic bracket game IDs and their feeder IDs. Match actual saved pairs as unordered team pairs against those identities, deduplicate the two directions, and keep result identity tied to the actual pair/version. A mismatch or a review/pending feeder blocks only dependent slots and explains why; it must not invent a loser or silently discard unrelated valid feeders. Never rewrite saved downstream pairings on a changed result: flag the inconsistency for member review, including when that later window is already locked/frozen. Apply the same identity rule to playoff W1/L1 and W2/L2.

8. **Gap — unused Round 7 and a living but idle team are not equivalent to a pending game.** Where: Designs 4 and 8; `lib/currentMatchup.mjs:13`; CSV Christmas round 7 (`is_dynamic=true`).
   Scenario: the winners-bracket champion wins Round 6, but Round 7's calendar row still exists. With fewer than two AS losses, the current selector can prefer this unused Christmas window over Regular Week 4; with no losses source it can also omit playoffs from its default candidate phases. An AS team waiting for Round 5 has no Round 4 pairing even though it is still alive.
   Suggested plan change: represent Round 7 as waiting, required, or not needed based on the Round 6 winner's bracket role, not merely team ID/order. Filter inactive tournament windows in automatic selection without deleting historical calendar data, and define idle-team/completed-tournament behavior and the handoff to regular season/playoffs. Feed deduplicated actual AS losses by team code at all intended call sites, using read-only result access on public pages. Add Round 6 wins by both finalists, unresolved/review Round 6, idle rounds and the post-tournament playoff transition tests.

### 5. Standings and seeding

**No finding on the confirmed order, shared OW on ties or Christmas exclusion.** Use the entire order in Confirmed 4 as the acceptance test, not only the first three terms in the shorter acceptance bullet. Always count starting-five points alone. The overlapping Christmas and regular windows must remain independent by `(season, season_type, week)`.

9. **Gap — the standings input and cutoff are not yet sufficient for reliable seeds.** Where: Designs 2, 3 and 5; Goal; imported calendar.
   Scenario: on Feb. 19, a Weeks 1-14 result is still under review; ranking only the rows already frozen yields plausible but incomplete Week 15 seeds. Later, using the same through-Week-14 table for playoffs ignores Week 15, despite the Goal explicitly requiring it. A team without a saved matchup can also disappear if scores are persisted only while iterating pairs, although OW examines all eight teams.
   Suggested plan change: store/return one score snapshot per configured team per window, separately from a single canonical matchup outcome (or explicitly constrain mirrored outcome rows). Define Week 15 seeding from complete regular Weeks 1-14, playoff seeding from complete regular Weeks 1-15, and show waiting/review reasons while required inputs are unresolved. Persist seed source/cutoff and review changes after pairings have been saved. Count W/L once per matchup, OW once per eligible window and all regular starter/T1/T2 season totals separately; exclude Christmas and playoffs from every regular-season tie metric, draw and seed query. Include a fixture where Week 15 changes fourth place and a simultaneous Christmas/regular window with different lineups and winners.

10. **Gap — multi-team head-to-head and the stored draw remain proposals with undefined outcomes.** Where: Design 5 and Open questions.
   Scenario: three tied teams split their mini-league and only two remain tied after that criterion. Reapplying head-to-head to that subgroup can give a different order than proceeding to season T1. Week 15 can also give tied teams unequal numbers of games against each other. A seeded random draw can change if tied-team iteration order/candidate weeks change, and the chosen week's starter scores can still tie.
   Suggested plan change: have Andrew confirm the proposed mini-league wins rule, how partial ties proceed and how unequal meetings are handled. Define the eligible completed regular weeks separately for Week 15 and playoff seeding. Store the actual drawn week as well as any seed, with season, seeding purpose/cutoff and a canonical tied-team set; allocate it atomically once, never as a side effect of a read. Specify whether an override invalidates that draw and what happens if the drawn scores also tie. Test reloads, concurrent draw creation, shuffled team input and a residual tie. Do not change the already-confirmed ordering of criteria.

### 6. Public reads and ESPN

**No finding in the stated intent:** Design 3 explicitly excludes public visits, and no result computation requires ESPN. There is an integration risk to prevent:

11. **Risk — a shared current-matchup/results helper could make public reads perform recording or a random draw.** Where: Designs 3, 5 and 8; `app/scoreboard/page.jsx:39`; `lib/commissionerData.js:52`.
   Scenario: the scoreboard needs tournament state and calls a new shared result loader that also freezes overdue windows, or `standings` creates the draw on demand. An anonymous page visit now writes through the server's service role. Reusing `loadWindow` also inherits its lock-sync write and commissioner authorization.
   Suggested plan change: separate pure/read-only score/result/standings reads from explicitly authorized recording, draw creation and override commands. Name each call site; do not put writes inside `chooseCurrentMatchup`, public loaders or a SQL read function. Draw creation belongs to a scheduled trusted process or a member action. Add a public home/scoreboard test whose Supabase mutation/RPC spies and ESPN/network-fetch spies must stay unused. Collector ingestion remains independent; a missing score on a page must not trigger collection.

### 7. Tests, deployment and build slices

12. **Risk — the plan lacks migration initialization/rollback and focused verification gates.** Where: Steps 1-7; `tests/commissioner-storage.test.mjs`; `db/live-scoring.sql` (schema.sql is the source of truth).
   Scenario: enabling the new job immediately freezes past windows using today's data; rolling the app back leaves the job mutating results; a table with only `frozen_at` cannot distinguish a missing run, pending snapshot and tied review. Current database tests require disposable loopback PostgreSQL and can skip, so a green `npm test` alone proves none of the new transaction guarantees.
   Suggested plan change: specify keys, foreign keys, status/winner checks, duplicate-direction policy, score completeness, result version and draw persistence. Add the canonical schema update, deployment order (additive migration, reviewed historical initialization, app, then job), rerun safety and rollback (disable new job, revert callers, retain frozen records/draws). Keep existing scoring RPC signatures compatible. Run disposable PostgreSQL tests for real SQL/JS score parity, DNP-to-next-game selection, specified/cancelled/postponed/stale games, missing lineups, midnight/late-game cutoff, correction before the first freeze, missed-job catch-up, forced deadline, freeze/override/reopen races and phase isolation. Record the DB test result explicitly, including any skip; retain `npm test` and the build for app changes.
   Suggested smaller sequence: (a) implement completion plus the result snapshot/recording contract and member result/override UI for one actual window, with operational scheduling and database checks; (b) add Christmas bracket suggestions and current-matchup integration; (c) add complete standings, persisted draws and Week 15/playoff suggestions. Give each slice acceptance criteria and its own review/checkpoint; do not defer the freeze contract until after bracket work.

### Questions still needing Andrew

- Does an eligible last-day game count in full after midnight, despite Confirmed 5's exclusion of points scored after the window ends? If so, what is the grace deadline and are corrections to already-final games during that period excluded? This is the conflict in finding 2, not a request to revisit the settled freeze requirement.
- Confirm the proposed three-or-more-team head-to-head method, treatment of unequal meetings and whether a partially resolved tie restarts for the remaining subgroup (finding 10).
- Which completed regular weeks are eligible for the last tie-break draw at each seeding cutoff, and what happens if the drawn week's scores also tie? Confirm persistence across recalculations/overrides (finding 10).
- At the finalization deadline, should absent lineups or unresolved/missing game data freeze as needs review with no automatic winner? That conservative behavior is recommended; the confirmed no-game zero rule does not define absent or uncollected data (findings 1 and 4).

**Verdict: Not ready to build as written. Settle the cutoff conflict and remaining league details, then amend the recording/execution, frozen-input, dependency and seeding contracts above. Member-only override access, the confirmed bracket numbering, the ranking order, OW ties and Christmas exclusion need no further product approval.**
