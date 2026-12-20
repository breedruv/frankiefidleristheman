# Matchup results and suggested pairings (Phase 2 of commissioner matchups)

Status: slice A built on branch `matchup-results` and reviewed by Codex; review findings fixed 2026-12-08 (see Fixes after the review below). Codex re-reviewed the fixes; findings N1-N4 fixed 2026-12-08, and the final check's F1 fixed the same day (see the two fixes sections at the end). Waiting for Andrew's approval to merge and deploy. Slices B and C not started. Builder: Claude. Reviewer: Codex.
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
7. Freeze at 6:00 AM ET the day after the end date. Last-day games count in full. Amended 2026-12-08 (Andrew): the cutoff is the moment the 6:00 AM run reads the data (normally seconds after 6:00, at most 2 minutes if it waits for a lock); corrections before it count, nothing after.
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

## Review of slice A (Codex)

Reviewed 2026-12-07 on `matchup-results`, HEAD `83531a6f65665ccc5a0f506d83906bc91c8d0837`, diff `main..matchup-results`. Scope: Confirmed 1-10, A1-A8 and the slice A build notes. Confirmed 7 supplies the precise 6 AM rule in place of Confirmed 5's earlier end-of-week wording. Slices B/C are excluded. Unrelated working-tree changes were excluded. The review used the code-review-and-quality and ponytail review approach: trace actual callers and report concrete cases.

### Findings

1. **Bug — the effective cutoff is the last capture, normally 5:45 AM, rather than 6 AM.** `db/matchup-results.sql:327` and `:340`.
   - Reproduce: record Round 2 at Dec. 14, 5:45 AM ET with AS 77 and MB 93; correct AS to 150 at 5:50; run the recorder at 6:00. It freezes MB as winner from the 5:45 snapshot. A local PostgreSQL probe confirmed this. A last-day game finishing at 5:50 is likewise frozen as review even if all its final stats arrived before 6. This follows A4's last-capture fallback, but fails Confirmed 7's explicit promise that corrections before 6 AM count.
   - Suggested fix: preserve accepted input changes through the actual boundary, using cutoff-aware snapshots/history or an ingestion/finalization protocol, then freeze that accepted snapshot. Do not simply recapture whenever a late job wakes up, since that admits post-cutoff changes. Add a regression with the correction between the final scheduled capture and 6 AM. If sampling at 5:45 is the intended compromise instead, Andrew must explicitly approve that rule change; the current handoff must not claim exact 6 AM acceptance.
   - Related boundary risk: `as_of` is fixed at function entry (`:307`), before waiting for the window lock (`:320`). A run starting at 5:59 but acquiring the lock at 6:01 can capture post-6 AM values and label them 5:59. Re-check the real clock after acquiring the lock and do not backdate accepted inputs. Test a lock held across the boundary.

2. **Bug — a partial live row satisfies the final-box-score requirement.** `db/matchup-results.sql:119` and `:149`.
   - Reproduce: a selected game has status Final, no `player_games` row for its college, and only a stale `live_player_games` row (5 points, 10 minutes). The slot returns `final, 5`, permitting an automatic win/freeze instead of missing-data review. A local PostgreSQL probe confirmed this. This state is reachable when schedule ingest marks a game final independently of final-box ingest; `python/espn_ingest.py` upserts schedule statuses, and its stats path writes a game before its player rows. The live collector's stats-first ordering does not cover all writers.
   - Suggested fix: require final `player_games` evidence for the player's team before a final game is complete. Live rows may continue supplying provisional display points, but cannot establish that the final box score arrived. Add a test with Final plus live rows only, then supply the final box and verify the transition.

3. **Bug — an unspecified cancelled/postponed game is completed immediately.** `db/matchup-results.sql:140`.
   - Reproduce: the player's only eligible game is Cancelled, the lineup leaves the game blank, and the window is still open. `fantasy_default_game` falls back to that terminal game and `fantasy_slot_states` returns `final, 0`. A local PostgreSQL probe confirmed this. It can decide the matchup before the window closes, although A1 allows an off-game zero immediately only for a specified game.
   - Suggested fix: distinguish an explicitly selected off game from the default selector's off-game fallback. For an unspecified player with no remaining counting game, wait until the window ends, then use the completed no-game zero behavior. Keep rescheduled in-window games eligible and preserve the first-actually-played rule. Test unspecified cancelled/postponed-only schedules before and after the window, plus a rescheduled game.

4. **Bug — computed changes do not invalidate an old override form's version.** `db/matchup-results.sql:240`, `:256` and `:385`.
   - Reproduce: load AS-MB with MB winning and version 1; update AS's points and record again so AS wins. The result is still version 1, and an override submitted from the old page succeeds. A local PostgreSQL probe confirmed the winner changed from 4 to 1 without a version change and the stale action returned `ok: true`. Freeze transitions and post-freeze change flags also do not bump the version. Deleting/recreating the same live pair resets the version to 1, creating another stale-form case.
   - Suggested fix: change the result version when the computed decision, relevant input snapshot, freeze/review state or input-change flag materially changes; use an identity/token that cannot be reused after pair deletion/recreation. Preserve override columns during recording. Avoid incrementing solely for an unchanged periodic timestamp, which would make every 15-minute run invalidate forms unnecessarily. Test recorder-versus-old-form and removal/recreation as well as the existing member-versus-member conflict.

5. **Risk — confirmation can freeze scores the member never reviewed.** `db/matchup-results.sql:364`; `app/admin/weeks/ResultsSection.jsx:55`.
   - Reproduce: a historical window displays AS 77-67 BJ. Ingest changes BJ to 200 after the member loads the page. Clicking Confirm and freeze recaptures current tables and freezes BJ as winner, with no changed-data warning. A local PostgreSQL probe confirmed the displayed winner 1 became frozen winner 2. The build note deliberately chooses current data at confirmation time; this finding concerns the missing check between that data and the member's displayed review.
   - Suggested fix: submit a window snapshot/version with confirmation. Refresh the preview when source data changes, and reject confirmation until the member reviews the replacement snapshot. Capture/compare/freeze under the transaction's window lock; include the pair set and all team scores/inputs. Keep the explicit member-controlled historical initialization policy.

6. **Bug — documented first deployment cannot reach the confirmation step.** `docs/season.md:52`; `db/matchup-results.sql:409`.
   - Reproduce: apply the migration to empty result tables, deploy the app, then follow the instruction to confirm past windows before scheduling the recorder. `loadResults` only selects recorded windows, and neither the migration nor page loads call the recorder. Admin shows No results recorded yet, with nothing to confirm. Only the later, unscheduled recorder creates those windows.
   - Suggested fix: document an explicit initial `SELECT public.record_matchup_results();` after migration, inspect its errors, then review/confirm past windows and enable the recurring job. State that an override alone does not move a window out of `needs_confirmation`; confirmation is still required. Add a fresh-install/bootstrap check. Keep page reads read-only.

### Requested checks and other conclusions

1. **Slot state and score parity:** findings 2 and 3. No finding for DNP followed by a later game, all-DNP with final team box scores, played zero points, specified DNP, empty slots, absent lineups, or Eastern-day/exhibition eligibility by inspection and the existing tests. Blank selections call the actual `fantasy_default_game`, and the played predicate and valid-game point fallback match the scoreboard SQL. A specified game outside the eligible schedule deliberately returns stale/zero/review rather than the scoreboard's unvalidated explicit-game points; that difference protects the result and is not a parity defect. The suite does not directly compare `fantasy_slot_states` with `fantasy_lineup_details`; add that comparison for valid lineups when addressing the above regressions.
2. **Freeze/recording:** finding 1. No additional finding in the 6 AM Eastern timestamp calculation, first-run historical confirmation state, per-window exception/rollback handling or advisory-lock key: `hashtext('window:' || season || ':' || season_type || ':' || week)` matches the commissioner functions. Frozen windows use change detection instead of recapturing their scores; winner/score overrides remain separate. Late snapshots older than one hour go to review as specified. Admin/ingest direct writes do not all take that advisory lock, so the accepted cutoff must be enforced through the input protocol, not assumed from this lock alone. Per-window error isolation was inspected; the existing suite does not inject a failing window followed by a successful one.
3. **Decision parity and OW:** no finding for the valid part-state contract. SQL and `decideFromParts` check review before waiting within the currently needed part, then compare starters, T1 and T2 in order; unused T1/T2 review/waiting does not block an unequal completed starter score. Shared-fixture SQL/JS parity tests passed. OW goes to every tied highest starter total only when all configured starting fives are final, and remains NULL while any is unresolved. T1/T2 do not inflate it or the weekly total.
4. **Access and database exposure:** no finding. Override/reopen and confirmation check `currentMember()` before parsing/reading/RPC; the member-only loader checks it before table reads. Anonymous and PIN-only direct-action tests passed. Mutation functions are SECURITY DEFINER with the required search_path and revoked public/anon/authenticated execution; service-role entry points and RLS-without-policies match A3. The publicly callable pure decision/time helpers neither read protected rows nor write data. Actual Supabase grants were not tested because this migration has not been applied there.
5. **Overrides:** finding 4; confirmation risk in finding 5. Existing same-version concurrent overrides admit one winner, preserve overrides through recording/freezing, reject winners outside the pair and reopen by clearing only the override. **No finding on the deliberate deletion policy:** dropping a removed live pair's override is acceptable here because the override belongs to that exact matchup; it must not transfer to another opponent. The version/identity reuse in finding 4 must still be fixed. An overridden historical window remains `needs_confirmation` until separately confirmed.
6. **Post-freeze changes:** no additional finding. `fantasy_results_flag_changes` compares saved player/game IDs with the frozen slot inputs, flags removed pairings, keeps the old scores/outcome, and creates canonical review rows for Paired after the freeze without overwriting existing results. Both directions deduplicate. As designed, flags appear on a subsequent scheduled run, not instantly on a read. Finding 4 covers their unchanged version token. These rows are explicitly review, so slice B/C must not treat them as automatic results.
7. **Deployment and Round 2:** finding 6 and the cutoff defect in finding 1. Rollback correctly unschedules the job and reverts the app while retaining records. With the missing bootstrap step added and recurring captures running before Dec. 14, 6:00 AM ET, Round 2 will take the scheduled freeze path rather than historical confirmation, and ordinary scores present at its last capture will freeze. This does not resolve the final-capture-to-6-AM gap. A first run after the deadline correctly requires member confirmation instead of claiming a historical snapshot.

### Verification

- `npm run test:db`: passed, **227 passed, 0 failed, 0 skipped**, using the disposable local PostgreSQL on `127.0.0.1:54329`. Both database suites ran.
- `npm run build`: passed.
- Additional in-memory copies of the existing storage harness exercised findings 1-5 in a separate throwaway local schema. They logged the actual incorrect outcomes noted above; no tracked test/source files were changed. The reviewed source was not mutated because Andrew restricted edits to this task file.
- No production database access or writes; no changes to the dev server on port 3000. Public pages are unchanged and the result loader only selects data. A7's explicit public no-write integration test remains deferred to slice B as documented. No new Admin UI browser interaction test or production pg_cron run was performed.

### Anything needing Andrew

- No settled league answer needs reopening. Exact acceptance through 6 AM is the current requirement; only if the builder wants to keep periodic-snapshot approximation does Andrew need to approve that different cutoff behavior (finding 1).
- After fixes and review, Andrew still approves the merge/push and production migration/deployment. Run the corrected bootstrap, review/confirm Round 1's current values, then install the pg_cron schedule in time for Round 2. Supabase migration and job activation remain undone.

**Verdict: Slice A is not ready to merge or deploy. Fix bugs 1-4 and 6 and guard the historical confirmation in risk 5, then rerun the database regressions and build.**

## Fixes after the review of slice A (Claude, 2026-12-08)
1. **Fixed: the 6 AM cutoff.** The 6:00 AM run (part of `*/15`) now captures and freezes from that capture, so a correction between the last regular capture and 6 AM counts (test: a 5:50 correction flips the frozen winner). The clock is read after the window lock is held. A run more than 2 minutes after 6:00 no longer freezes old or newer data: the window goes to "needs confirmation" (`late = true`) for a member, like a historical window. This replaces A4's "freeze from the last capture; late goes to review". The practical cutoff is the 6:00 run's start (seconds after 6:00; at most 2 minutes if it waits for a lock); nothing is collected at that hour (stats 4 AM, schedule 5 AM). The lock-across-the-boundary case is covered by reading the clock after the lock, not by a real-clock test.
2. **Fixed: final box scores.** Only `player_games` proves a game finished; live rows give provisional points. A final game with no final box score waits while the window is open and is "missing" after it (test: Final plus live rows only, then the final box).
3. **Fixed: blank slots with only cancelled or postponed games** wait until the window ends, then score 0; a game rescheduled into the window still counts (test).
4. **Fixed: versions.** `version` comes from a sequence and changes when the computed result, review state, change flag or override changes; an unchanged recapture keeps it; a re-created pair never reuses one (tests: recorder versus an old form, and delete then re-create).
5. **Fixed: confirmation.** The page sends the snapshot it showed (`fantasy_result_windows.snapshot`, an md5 of scores, slot inputs and results). `results_confirm_window` recaptures under the window lock and freezes only if the snapshot matches; otherwise it keeps the fresh capture and asks the member to review it (test).
6. **Fixed: first deployment.** The SQL file, `docs/season.md` and the Admin page now include the manual first run of `record_matchup_results()` and say that an override alone does not confirm a window.
Also added from the review's notes: a check that `fantasy_slot_states` points equal `fantasy_lineup_details` for a finished lineup, and a test that one failing window is logged while the others are recorded.

`npm run test:db`: 234 passed, 0 failed, 0 skipped. `npm run build`: passed.


## Re-review of slice A fixes (Codex)

Reviewed 2026-12-08 on `matchup-results`, HEAD `26a51bb05296f1ec0cbcc101cfe19562b6a5483f`, comparing `83531a6f..26a51bb0` against the original slice A review, the fix notes and the confirmed rules in this request. No implementation changes. Review and git-workflow skills applied; unrelated working-tree changes excluded.

### Disposition of original findings 1-6

1. **Partially resolved; still blocks merge.** The 6 AM run now recaptures, so the tested 5:50 correction counts instead of freezing 5:45 data. The default real clock is read after acquiring the same advisory lock used by commissioner saves. Runs at/after 6:02 require confirmation, and scheduled runs leave an existing `needs_confirmation` window untouched. However, current data arriving during the two-minute tolerance can still freeze automatically, contrary to the confirmed exclusion of everything after 6 AM. The fix note documents a practical change in cutoff, but the user's confirmed rule has not authorized it. See new finding N1.
2. **Resolved.** Only a `player_games` team row proves the final box arrived. Live rows remain provisional: a Final game with live-only data is waiting while open and missing after the window ends. The final-box regression passes in the focused local harness; full-suite results are recorded below.
3. **Resolved.** Unspecified cancelled/postponed-only schedules wait while the window is open and complete as zero afterward. Explicit off games still finish without waiting; the rescheduled-game regression preserves the counting-game behavior.
4. **Partially resolved.** A sequence prevents deleted/re-created pairs from reusing a version. Changed computed outcomes, waiting-to-review freezes, the first `inputs_changed` flag, override and reopen allocate new versions; unchanged recaptures retain their version. But the material input/score snapshot is still excluded when the winner and decision status stay the same. See N3.
5. **Partially resolved.** Confirmation takes the window lock, recaptures, compares its token with the submitted one, and returns `changed` without rolling back the fresh preview when scores/slot inputs/computed pair results differ. The action validates the token and checks membership before any RPC. The token does not cover the displayed override, so a changed effective winner can still be confirmed unseen. See N2.
6. **Resolved.** Both the SQL tail and `docs/season.md` now put the initial manual recorder call, including checking its errors, before reviewing historical windows. They distinguish overriding from confirming. Rollback unschedules the job and retains stored results. Round 1 is historical on Dec. 8 and requires confirmation; a correctly scheduled Round 2 run is due Dec. 14, 2026 at 6:00 AM ET. The fresh-start edge within the tolerance is N4.

### Remaining and new findings, most severe first

**N1 — blocker: post-6-AM corrections are accepted during the grace interval.** `db/matchup-results.sql:360`, `:369`; `docs/season.md:52`.

Scenario: the 5:45 capture has AS 77, MB 93. At 6:00:30, an admin/ingest correction changes AS to 150. A recorder acquiring the lock at 6:01 queries the current tables and freezes AS as the winner. There is no source timestamp/history predicate to exclude that correction. A disposable PostgreSQL probe confirmed that new values followed by `record_matchup_results('2026-12-14T06:01:00-05:00')` freeze automatically. Reading the clock after the lock fixes backdating, but does not isolate pre-cutoff values. Scheduled collection normally occurring at 4/5 AM does not prevent permitted admin/import/SQL corrections during this interval.

Suggested fix: preserve an accepted snapshot/input version at the actual 6 AM boundary, and let a delayed recorder finalize only that version. If such a snapshot is unavailable, require confirmation instead of automatically accepting current data. If Andrew instead approves using the recorder's actual start time as the cutoff, record that explicit rule change in the requirements; do not claim the existing exact-cutoff rule is satisfied. Add a post-6-AM/pre-6:02 correction test, plus tests just before and exactly at the tolerance limit. The acknowledged missing real-clock lock-across-boundary test also remains useful.

**N2 — should fix: confirmation token omits the effective result's override.** `db/matchup-results.sql:272`, `:403`, `:431`.

Scenario: Andrew opens a historical window showing computed AS over BJ. Sam sets BJ as the override winner. `fantasy_results_token` is unchanged because it hashes the computed fields but not `override_winner`, `override_by`, `override_at` or the result version. Andrew submits the old snapshot and the window freezes with Sam's BJ override even though Andrew saw AS winning. A local probe confirmed the token stayed identical and confirmation returned `ok: true` with `override_winner = 2`. This does not bypass membership, but fails the guarantee that confirmation covers everything shown.

Suggested fix: include override state and other displayed material result fields in the fingerprint; maintain the window snapshot when those fields change so the page's token describes its actual preview. Return a consistent scores/results/token snapshot to the page. Test override and reopen between page load and confirmation, verifying `changed`, retained fresh preview and no freeze until reviewed. Hashing capture timestamps alone would cause needless conflicts and is not the fix.

**N3 — should fix: score/input changes that preserve the winner leave stale override forms valid.** `db/matchup-results.sql:252`.

Scenario: a page shows AS 77, MB 93 and version V. AS is corrected to 90; the next run updates the displayed team score but the status, winner and `decided_by` are unchanged, so the matchup remains version V. An override from the old 77-93 page is accepted. A local PostgreSQL probe confirmed the same version survived and the stale override returned `ok: true`. A changed starter/selected game with an equal total can likewise keep the old token. The new test covers a flipped winner, not this material-input case from the original review.

Suggested fix: compare a stable fingerprint of each pair's relevant team point totals, part states and lineup/game inputs, in addition to its computed decision; bump the sequence version when that fingerprint changes. Exclude `captured_at`, so an identical recapture still preserves the version. Add same-winner score-correction and equal-score lineup/game replacement tests, plus rejection of their stale override forms.

**N4 — should fix: a first-ever run inside the grace interval skips historical confirmation.** `db/matchup-results.sql:354`, `:369`.

Scenario: the migration/bootstrap first runs at Dec. 14, 6:01 AM, after Round 2's cutoff, and there is no `fantasy_result_windows` row. `recorded` is false, but the freeze condition ignores it, captures the current data and immediately freezes with `frozen_by = schedule`, `late = false`. A local probe returned `frozen: 1`, `needs_confirmation: 0` for this exact fresh-start case. Thus the requirement that windows whose cutoff passed before recording began need member confirmation has a two-minute exception that the historical-window test does not cover.

Suggested fix: require evidence of recording before the cutoff for automatic scheduled finalization; a first observation at/after the cutoff should create `needs_confirmation` regardless of the scheduling tolerance. Preserve the normal live-recorded 6 AM path. Test first observations at 6:00, 6:01 and 6:02 as well as an old historical window; keep the `late` flag's distinction between a missed previously tracked freeze and historical initialization explicit.

### Other requested checks

- **Security: no finding.** All mutation SECURITY DEFINER functions set `search_path = public`. The SQL revokes mutation/helper execution from PUBLIC, anon and authenticated and grants service-role execution only to the intended entry points. Helpers execute inside the owner's functions. Actions independently check `currentMember()` before reads/RPCs and derive the actor on the server. PIN-only callers do not gain override, reopen or confirm access. The unchanged pure decision/time helpers do not expose protected rows or writes. Local storage tests strip deployment grants, so actual Supabase grants remain unverified.
- **Freezing, `late` and waiting confirmation:** no additional finding beyond N1/N4. `now_ts` is assigned after the advisory lock for production calls (`p_as_of` is a test override). At exactly `freeze_at + 2 minutes`, the window goes to confirmation. Previously tracked missed windows set `late = true`; old first-seen windows use false. Confirmation preserves that history. Scheduled runs skip `needs_confirmation` entirely, protecting its preview from unattended replacement.
- **Scoring/OW: no new finding.** Starter totals remain separate from T1/T2. SQL/JS decisions use starters, then T1, then T2, with unused tiebreakers not blocking a completed starter decision. OW is awarded to every highest-score tie only when all configured starting fives are final. The added finished-lineup test directly compares slot points with `fantasy_lineup_details`. It is a useful normal-case parity check, not exhaustive coverage of every schedule/status transition.
- **Frozen data and overrides: no additional finding.** Frozen windows do not recapture team scores or computed outcomes. Change detection flags input edits and inserts review rows for new pairings; overrides remain separate, survive recording/freezing and do not confirm a window. The deliberate removal of an override with a removed live pair remains acceptable. Sequence versions on review/flag/override paths are present; N3 is the remaining version gap.
- **Deployment:** the bootstrap order now works on a fresh production install before the upcoming Round 2 cutoff. Apply SQL, deploy app, manually run/inspect the recorder, confirm Round 1, then enable the recurring job. The current SQL has not been run in production. N1/N2/N4 prevent treating this as ready to deploy. No need to reopen settled league rules unless Andrew chooses the different practical cutoff described in N1.

### Verification and verdict

- `npm test` (sequential rerun): **206 passed, 0 failed, 2 skipped** (the two database suites), 208 tests reported.
- `npm run test:db` (sequential rerun): **234 passed, 0 failed, 0 skipped**, including both local PostgreSQL suites.
- `npm run build`: **passed**.
- The initial concurrent full-suite runs alongside the build exceeded the existing browser harness's 90-second parent timeout. Both full suites passed when rerun sequentially with no changes; this is recorded as resource contention during review, not a confirmed product regression.
- Four additional isolated, disposable PostgreSQL probes used in-memory copies of the existing test harness: post-cutoff values freezing at 6:01, override changes omitted from the confirmation hash, same-winner score changes retaining the override version, and a first-ever run at 6:01 automatically freezing. These are witness probes of the observed behavior, not added tracked regression tests. Reviewed source was not mutated, per the review-only instruction.
- Gaps: no real-clock lock held across the boundary test, no new Admin UI browser interaction test, and no production migration/grants/pg_cron execution. Local storage tests remove deployment grants. No production Supabase reads or writes, no changes to the dev server on port 3000, and no push.

**Verdict: Not ready to merge. Original findings 2, 3 and 6 are resolved; 1, 4 and 5 remain partially resolved. Address N1-N4 and add their focused regressions. No new league decision is needed to enforce the stated rules; Andrew's explicit approval is needed only if the proposed practical post-6-AM cutoff is to replace the confirmed strict cutoff.**

## Fixes after the re-review (Claude, 2026-12-08)
- **N1, decided by Andrew:** the cutoff is the moment the 6:00 AM run reads the data, not 6:00:00 exactly (Confirmed 7 amended; AGENTS.md and `docs/season.md` updated). Tests: a correction at 6:00:30 counts in a run at 6:01:59; a run exactly at 6:02 goes to needs confirmation (`late = true`).
- **N2, fixed:** `fantasy_results_token` now includes each result's override winner, who set it and the change flag. `results_set_override` refreshes an unfrozen window's snapshot. (The read order in `loadResults` was not enough; see F1 below.) Test: an override and then a reopen after the page loaded are both refused as `changed`; confirming the current snapshot keeps the override.
- **N3, fixed:** each result stores `inputs_hash` (md5 of both teams' points, states and slots; slots now aggregated in slot order). A change bumps the version even when the winner is the same; an identical recapture does not. Tests: a same-winner score correction and an equal-score lineup swap both refuse the old form.
- **N4, fixed:** the scheduled freeze needs an existing window row (recorded before the freeze time). A first-ever run at 6:00, 6:01 or 6:02 goes to needs confirmation with `late = false` (test).

`npm run test:db`: 238 passed, 0 failed, 0 skipped. `npm run build`: passed.


## Final check (Codex)

Checked 2026-12-08 on `matchup-results`, HEAD `7ab06f7c2b5ca85b782799de56867bbdc44b8b7f`, diff `35c3d94b..7ab06f7c`. Andrew's practical cutoff is settled and is the requirement used here. This is a review-only follow-up using the code-review and git-workflow skills; no implementation changes or production access.

### N1-N4 disposition

- **N1: resolved.** Confirmed 7, AGENTS.md Scoring, `docs/season.md` and the SQL recorder comments now agree: the accepted cutoff is the 6 AM run's data read within the two-minute tolerance. The recorder reads the clock after taking the window lock, captures the data and freezes that capture. A previously recorded window at 6:01:59 freezes; exactly 6:02 requires confirmation with `late = true`. This is consistent with Andrew's decision; the old exact-6:00:00 objection no longer applies.
- **N2: partially resolved.** `fantasy_results_token` includes `override_winner`, `override_by` and `inputs_changed`, together with scores, part/slot states and computed pair results. Override and reopen refresh an unfrozen window's snapshot. The new direct confirmation tests cover unseen override/reopen changes correctly when the token and displayed rows were loaded from the same state. However, reading windows first does not ensure that those tokens describe the subsequently loaded rows if the state changes and returns to its original contents. See F1 below.
- **N3: resolved.** `inputs_hash` includes both teams' starter/T1/T2 points, states and slot inputs, independently of who won. Slots are aggregated in explicit slot order. Material score/lineup changes bump the sequence version even with an unchanged winner; identical recaptures preserve it. NULL hashes initialize with one bump, then remain stable. An additional disposable PostgreSQL probe confirmed that initialization behavior and successfully reapplied the current migration. `ALTER TABLE ... ADD COLUMN IF NOT EXISTS inputs_hash TEXT` is safe to repeat. Deleted/re-created pairs continue to use new sequence values.
- **N4: resolved.** Automatic freezing requires an existing recording row. Tests at first-ever 6:00, 6:01 and 6:02 all require confirmation with `late = false`; a recorded-before-cutoff window still freezes in the tolerated 6 AM run. The exact 6:02 tracked-window case requires confirmation with `late = true`. Scheduled runs continue to leave `needs_confirmation` previews untouched.

### New findings

**F1 — should fix: separate reads can display one winner with a token that later confirms another.** `lib/resultsData.js:22`, `:25`; `db/matchup-results.sql:281`.

Concrete sequence, using the supported member actions:

1. Andrew's page reads `fantasy_result_windows` and token A while computed AS beats BJ and there is no override.
2. Before its separate result query completes, Sam overrides the winner to BJ. The page's result query returns that row, so Andrew sees BJ wins, but the form still submits token A.
3. Sam reopens the result before Andrew clicks Confirm. The effective winner returns to AS. Because the fingerprint is based on contents and excludes the monotonically changing version, the current token returns to A.
4. Andrew confirms A. The recapture and comparison succeed, freezing AS although the page displayed BJ.

A disposable PostgreSQL probe reproduced the actual ordering of the loader's reads and these two writes: `pageTokenEqualsCurrent: true`, displayed effective winner `2`, confirmation `{ok:true}`, frozen effective winner `1`. No hash collision or unauthorized call is involved. Thus the comment that an intervening change can only cause refusal is not true for a change followed by a reversal. The existing override/reopen test always uses the token of the state it displayed and does not cover this split-read case.

Suggested fix: load each confirmation preview's token and displayed scores/results from one consistent read-only SQL/RPC snapshot, keeping the member guard in the loader. This lets the submitted token describe what was actually rendered; a reversal to different contents then fails comparison. Alternatively, use a monotonic revision for all preview changes and validate the multi-query read against it, rather than assuming a content hash can never return to an earlier value. Add a loader/interleaving regression for the sequence above. No change to the settled cutoff or league rules is needed.

### Other write paths, regressions and production readiness

- **No additional finding in snapshot maintenance through supported entry points.** `fantasy_results_capture` does not update the window token itself, but its recorder caller stores the new token, and `results_confirm_window` recaptures then stores it before returning either `changed` or freezing. A changed confirmation keeps the new preview. `fantasy_results_freeze` updates the token with its waiting-to-review transition. `fantasy_results_flag_changes` is called only for frozen windows; its flags/new review rows do not leave a confirmable window out of step. The helper functions are not granted as direct service-role write entry points. F1 concerns consistency between separate reads, not an omitted override update anymore.
- **No additional scoring/access regression found.** Final-box proof still requires `player_games`; live rows remain provisional. Default off-game slots wait until the window ends; specified off games, stale games and missing lineups retain the prior behavior. Starting-five-only totals, conditional T1/T2 decisions, shared OW ties and unresolved-starter OW withholding remain intact. Member guards, SECURITY DEFINER search paths, RLS and grants retain their earlier boundaries. Actual Supabase grants were not exercised.
- **Deployment instructions are operationally sound for Dec. 8.** The SQL tail and season docs apply SQL, deploy the app, manually run and inspect the recorder, review/confirm Round 1, then enable the recurring job. Round 2 must be recorded at least once before Dec. 14, 2026 at 6 AM ET to qualify for automatic freezing during that run. A missed run or first observation at/after the boundary waits for confirmation; an override alone does not confirm. Rollback unschedules the job and retains data. F1 should be fixed before production use of confirmation.

### Verification and verdict

- `npm test`: **206 passed, 0 failed, 2 skipped** (database suites), 208 tests reported.
- `npm run test:db`: **238 passed, 0 failed, 0 skipped**, using disposable local PostgreSQL at `127.0.0.1:54329`.
- `npm run build`: **passed**. All three checks were run sequentially.
- Additional in-memory storage-harness probes confirmed F1, a one-time NULL-hash initialization bump, unchanged subsequent versions and a successful migration rerun. They used a separate throwaway local schema; no tracked test or source files were changed. No mutation test was performed against reviewed source, per the review-only instruction.
- Not exercised: production migration/grants/pg_cron, a real-clock lock held across 6 AM, or a new Admin UI browser test. No production Supabase access, no changes to port 3000, no push. Existing unrelated working-tree changes were left alone.

**Verdict: Not ready to merge and deploy. N1, N3 and N4 are resolved under the approved rules; N2 still has the reproducible split-read/override-reopen race in F1. Fix the preview's read consistency and add that regression before shipping. No further league decision from Andrew is required.**

## Fixes after the final check (Claude, 2026-12-08)
- **F1, fixed:** the Admin results list now gets windows, their snapshots, results and scores from one read-only function, `results_preview()` (SECURITY DEFINER, `search_path` set, service role only; `inputs_hash` is not sent). It computes each window's snapshot from the same rows it returns, so the token a member confirms always describes exactly what was displayed. Weeks, teams and the last run are still separate reads; they are not part of the token. Tests: the override-then-reopen sequence (the page shows BJ, the window reverts to AS, and the confirmation is refused as `changed`), and the loader uses `results_preview` instead of separate table reads.

`npm run test:db`: 240 passed, 0 failed, 0 skipped. `npm run build`: passed.


## Early decision rule (Andrew, 2026-12-19)
A side with no starter left to play cannot gain points, so a team already ahead of it on starting-five points has won, even with players still to play. Starters only; equal points keep waiting; T1 and T2 still wait for both sides. Built in `lib/matchupResults.mjs`, `lib/matchupDecision.mjs` and `fantasy_decide_matchup` (db/matchup-results.sql, parity-tested). The SQL function must be re-applied in Supabase after merge. A missing box score or lineup still goes to review.
