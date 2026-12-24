# Review brief: Christmas bracket, early decision, scoreboard badges, OW tiebreak

For: Codex (reviewer; Claude wrote the code). **Review only: no code changes.** Add findings to the "Findings" section at the bottom of this file. Do not rely on Claude's chat history; this file is the handoff.

## What to review
Branch `ow-tiebreak` (stacked on `christmas-bracket-b`), 10 commits, nothing merged or pushed. Diff: `git diff main..ow-tiebreak` (19 files). Not merged to `main`; the working folder has Andrew's unrelated untracked files (`backups/`, `saved_page.html`, `scripts/run-kenpom.cmd`, `python/kenpom_save.py`, the `College Basketball` submodule marker): ignore them.

Four pieces, in commit order:

1. **Christmas bracket logic and suggestions (slice B of `tasks/matchup-results.md`).** `lib/bracket.mjs` (pure: games R1-G1..G4, W2-A/B, L2-A/B, W3, L3-A/B, L4, L5, F6, F7 with feeders), `lib/bracketData.js` (read-only loader, commissioner access, uses recorded results first, otherwise live `fantasy_lineup_scores` for ended windows, marked provisional), `app/commissioner/page.jsx` + `CommissionerClient.jsx` (BracketPanel and a "Fill in the bracket pairings" button that only fills the form). Tests: `tests/bracket.test.mjs`.
2. **Early-decision rule.** A side with no starter left to play cannot gain points, so an opponent already ahead on starting-five points has won (starters only; equal points keep waiting; T1/T2 still wait for both). `lib/matchupResults.mjs` (`decideFromParts`), `lib/matchupDecision.mjs` (`decideMatchup`), `fantasy_decide_matchup` in `db/matchup-results.sql`. Parity cases in `tests/helpers/decisionCases.mjs`. **Already applied in Supabase** (migration `early_decision_matchup`).
3. **Scoreboard badges.** `lib/scoreboardFocus.mjs` (`starterSummary` adds `playing`, `toPlay`, `ready`, `t1`, `t2`; `clinchedSide`; `overallWinners`), `app/scoreboard/page.jsx`, CSS, sample data. "N playing · N to play" under each team; a plain **W** badge when a matchup is decided on starters (early or both finished); **OW** replaces W for the week's Overall Win. OW is regular season only and appears only after all eight teams have five saved starters and none has a starter left.
4. **OW tiebreak.** Teams tied for the top starting-five score go to T1, then T2, narrowing the tied group each time; still tied after T2 share it; a tie waits for the tied teams' T1/T2 to finish. `fantasy_results_capture` (CTEs c0 to c3 and `ow`) in `db/matchup-results.sql`, mirrored by `overallWinners` in JS. **Already applied in Supabase** (migration `ow_tiebreak_capture`); the recorder is not scheduled in pg_cron yet.

## Confirmed rules to check against (Andrew, 2026-12-19; also in `AGENTS.md`)
- Weekly score is the starting five only; never add T1/T2. Compare T1 to T1 only when starters tie; T2 only when starters and T1 tie.
- Early decision, as above. A missing lineup or box score still goes to review; review wins over early decision.
- OW: highest starting-five score among all eight teams, regular season only (never Christmas or playoffs); ties go to T1 then T2 like a normal game; three-way ties narrow the same way; tied through T2 share it.
- Christmas bracket (AGENTS.md, 2026 calendar). Round 3 to Round 4 for 2026: SL v AS in L4 (team 3 v team 1) is the expected answer from the real Rounds 1-3.
- Suggestions never write or rewrite a saved pairing. Only a signed-in member or a PIN holder reaches `/commissioner`; the PIN holder may read lineup-entry data, save lineups, set matchups and lock a window, nothing else.

## Where to look hardest
1. **Parity of the two decision paths.** `fantasy_decide_matchup` (SQL) vs `decideFromParts` (JS) vs `decideMatchup` (JS) vs the scoreboard's `clinchedSide`. They should agree on early decision. Note `clinchedSide` uses `left === 0` and `ready`, not the DB's slot states: find any input where the scoreboard says W but the recorder says waiting/review (or the reverse). Examples to try: a starter with no scheduled game, a postponed game, a DNP in a final game with a later game left, a missing box score.
2. **Early decision against the freeze rules.** A matchup can now be `decided` before the window ends. Check `fantasy_results_freeze`, `results_confirm_window`, the late-freeze path, the changed-inputs flag and member overrides for anything that assumed "decided means both sides final". Could an early decision be frozen with a winner that a later stat correction would flip? (Points of the leader only rise; the finished side can change only by a correction.) Is anything written that cannot be undone?
3. **OW SQL.** Read the window-function chain. Check: `in0` NULL when `starter_points` is NULL; windows with fewer than eight teams (idle Christmas teams, a team with no `part_state` rows is dropped by the inner join); `n0 = 1` with a review state elsewhere; `t1_ready` when a tied team has no T1 (state NULL, not 'final'); T2 stage reached only when `n1 > 1`; teams that are not tied get FALSE once T1/T2 are needed, and NULL only for undecided tied teams; a window where the best score is 0. Is `NULL` for undecided what downstream code (`results_preview`, token, Admin → Weeks `ResultsSection.jsx`, freeze) expects? Does a frozen window keep the OW it had at freeze?
4. **OW scoped to the regular season.** The database computes `overall_win` for every season type (the existing storage tests use Christmas). Confirm nothing counts Christmas or playoff OW anywhere (standings slice C is not built). Is it acceptable that the column is filled for Christmas, or should capture write NULL there?
5. **Bracket logic edge cases** (`lib/bracket.mjs`): a saved pairing in a round that involves a bracket team but a different opponent (`differs`); a changed feeder result after a later pairing was saved; a pair saved twice; byes and idle teams; F7 "needed" only when the Round 5 winner beats the winners-bracket champion in Round 6; results with a winner that is not in the pair. `savedPairs` comes from `fantasy_matchups` rows with `fantasy_team_id < opponent`; check a window with an odd/partial set of rows.
6. **`lib/bracketData.js` access and reads.** It checks `commissionerAccess()` itself. Confirm it makes no write or RPC write (it calls `fantasy_lineup_scores`, a read function). It reads `fantasy_matchup_results` through the service role. Check: provisional scoring uses `decideMatchup` with `complete: true` for any window that has ended (Eastern day after `end_date`), before the 6:00 AM freeze, so it can differ from the later frozen result; is the provisional label enough? Is a PIN holder allowed to see these results (they are scores, not lineups)?
7. **Commissioner UI.** `BracketPanel` and the "Fill in" button: the button only calls `setSlots`; saving still goes through `saveMatchups` and its lock/version checks. Confirm a locked window shows no way to apply a suggestion, that `suggested` excludes `differs` and `not-needed`, and that a failed bracket load never blocks the page (`{ error: true }`).
8. **Scoreboard.** Signed-out and member views both read lineups through existing queries; the new fields come from the same rows. `clinchedSide` requires five saved starters. `overallWinners` requires `cardTeams.length === teams.length` and `seasonType === "regular"`; check a regular week where a team has no pairing. Check badge accessibility (`abbr` with `title`; the visible text is only "W"/"OW") and the layout at phone width.
9. **Tests that changed meaning.** `tests/matchup-results-storage.test.mjs`: the unfinished-at-freeze case now uses team 7 (the trailing side) because an unfinished leader is clinched; the "OW ties" case now expects the share only because T1/T2 tie. Are these weakened or correct? Is there a missing test (OW with fewer than eight teams, review state in a tied team's T1, early decision then a later correction)?

## How to verify
- `npm test` (expect 290 pass, 0 fail, 4 skipped).
- `npm run test:db` (local disposable PostgreSQL; password in `%USERPROFILE%\.ffi-test-pg`; expect 337 pass, 0 fail, 0 skipped).
- `npm run build`.
- Scoreboard preview (dev only): `npm run dev`, open `/scoreboard?sample=scoreboard` (John B v DD shows W; no OW because other cards still have starters left).
- Do not read `.next/`, `node_modules/` or `out/`. Do not run SQL against production or change the working folder. The Supabase project already has the two functions above applied (read-only checks only, and only if you have access).

## Live data worth knowing (read 2026-12-19)
Real 2026 Christmas Rounds 1-3 are saved and all final-looking except Round 3 still in play (ends Dec. 20, freezes 6:00 AM ET Dec. 21). No recorded results exist (`fantasy_matchup_results` and `fantasy_team_window_scores` are empty; the recorder is not scheduled). The bracket module's Round 4 answer on those scores is L4 = team 3 v team 1; two Round 3 results are close (3v7 by 2, 1v8 by 4).

## Out of scope
Slice B items not built yet: the current-matchup choice using AS's real tournament losses (`lib/currentMatchup.mjs`), the public no-write test, the Christmas/Regular pages, bracket view, game-context labels, "who plays next". Slice C (standings, draws, Week 15, playoffs). The submit/overlap plan.

## Report format
Per finding: **Where**, **Scenario** (concrete data that produces the wrong result), **Severity** (blocks merge / fix soon / nit). End with a verdict: ready to merge, ready after fixes, or not ready. Separate "bugs" from "rule questions for Andrew".

## Findings
Codex review, run by Claude through `codex exec -s read-only` on 2026-12-19 (Codex could not run `test:db` or `build` in its sandbox; Claude's own runs passed). Verbatim:

This change adds Christmas bracket suggestions, early matchup decisions, scoreboard W/OW badges, and OW tiebreakers. I found three merge blockers and three follow-up issues.

**Bugs**

1. **“Fill in” can remove saved pairings.**
   
   **Where:** [CommissionerClient.jsx:201](/C:/Users/AndrewBreedlove/Documents/VS%20code/frankiefidleristheman/app/commissioner/CommissionerClient.jsx:201), with the suggestion filter at line 340.
   
   **Scenario:** Round 1 has saved pairings `1v3` and `2v4`. The bracket marks the expected `1v2` and `3v4` as `differs`, leaving `5v6` and `7v8` eligible for the button. “Fill in” replaces the entire form with those latter pairings. Saving then deletes the previously saved pairings because the save function replaces the window’s rows.
   
   **Severity:** **blocks merge**.
   
   Preserve saved pairings and fill only available slots with teams that are still unpaired. Add a regression covering mixed saved differences and suggestions.

2. **Provisional bracket scoring declares incomplete results final.**
   
   **Where:** [bracketData.js:55](/C:/Users/AndrewBreedlove/Documents/VS%20code/frankiefidleristheman/lib/bracketData.js:55).
   
   **Scenario:** An ended round has no recorded result. Team A has four finalized starters totaling 80 and a fifth starter with a missing box score; Team B has a complete 70. The totals-only RPC returns 80–70. The loader sets `complete: true` for every part, declares A the winner, and feeds A into the next round. Missing T1/T2 data can likewise become zero and incorrectly settle a tie.
   
   **Severity:** **blocks merge**.
   
   Use the canonical completeness and review states. A provisional warning does not make missing data a valid completed result.

3. **Scoreboard W and OW badges can contradict the recorder.**
   
   **Where:** [scoreboardFocus.mjs:49](/C:/Users/AndrewBreedlove/Documents/VS%20code/frankiefidleristheman/lib/scoreboardFocus.mjs:49), particularly `ready`, tiebreaker `done`, and `clinchedSide`.
   
   **Scenario:** A has five saved starters, four totaling 80, and a fifth whose game says Final but whose box score is missing. B has a complete 70. The scoreboard gives A `ready: true`, `left: 0`, and W; the recorder requires review after the window ends. I reproduced that disagreement directly.
   
   Another reproduced case: A has 70 and an unscheduled starter during an open window; B has 80 with a live starter. The scoreboard gives B W, while the recorder waits because both starting fives remain unfinished. Unspecified postponed games have the same problem. Missing or unfinished tiebreaker data can also produce premature OW badges.
   
   **Severity:** **blocks merge**.
   
   Badge decisions need the same slot states as recording. Saved player IDs and absence of an upcoming/live game do not prove completion.

4. **Badges can change after the result freezes.**
   
   **Where:** [scoreboard/page.jsx:75](/C:/Users/AndrewBreedlove/Documents/VS%20code/frankiefidleristheman/app/scoreboard/page.jsx:75), and the `clinchedSide` call at line 126.
   
   **Scenario:** A freezes as the starter winner and OW recipient at 81 points, ahead of B’s 80. A later source correction changes A to 79. Stored results correctly retain A, but the scoreboard recomputes badges from current lineup details and switches them to B. A member override is also ignored by the badge calculation.
   
   **Severity:** **fix soon**.
   
   Use recorded frozen outcomes and effective member overrides when available.

5. **Christmas and playoff results still receive and display OW.**
   
   **Where:** [matchup-results.sql:254](/C:/Users/AndrewBreedlove/Documents/VS%20code/frankiefidleristheman/db/matchup-results.sql:254), consumed by [ResultsSection.jsx:72](/C:/Users/AndrewBreedlove/Documents/VS%20code/frankiefidleristheman/app/admin/weeks/ResultsSection.jsx:72).
   
   **Scenario:** Capture the existing eight-team Christmas fixture with all starters final. SQL assigns OW, and Admin → Weeks appends `(OW)` without checking the season type. The public scoreboard correctly suppresses it.
   
   **Severity:** **fix soon**. This is inherited behavior retained by the changed capture logic.
   
   Write `NULL` outside the regular season and guard the display. Standings are not built, so I found no standings consumer currently counting these values.

6. **The scoreboard invents a zero-score exception to OW.**
   
   **Where:** [scoreboardFocus.mjs:94](/C:/Users/AndrewBreedlove/Documents/VS%20code/frankiefidleristheman/lib/scoreboardFocus.mjs:94).
   
   **Scenario:** All eight teams legitimately finish with zero starter points. Team A wins the T1 comparison. SQL awards A OW, but `overallWinners` returns an empty set because `best <= 0`. The confirmed rule contains no minimum-score requirement.
   
   **Severity:** **fix soon**.
   
   Remove the zero-score exclusion and update the test that currently requires it.

**Rule question for Andrew**

Does commissioner PIN access explicitly include viewing bracket results and overridden winners? `loadBracket` checks commissioner access correctly, but then exposes result information through service-role reads. The current permission wording permits lineup-entry reads and enumerated commissioner operations. Clarify whether bracket-result reads belong within that scope.

**Other review conclusions**

- The bracket feeders produce the expected Round 4 pairing, **SL v AS (`3v1`)**. Conditional Round 7 and invalid-winner handling look correct.
- The loader performs reads only. Bracket-load failure is caught, locked windows hide Fill/Save, and saving retains the existing authorization, lock, and version checks.
- SQL and `decideFromParts` preserve review precedence over early decisions. Their early-decision conditions agree.
- Recording recaptures before freezing, so corrections before the cutoff can reverse an early decision. Frozen storage retains its scores and OW; the display issue is finding 4.
- The OW narrowing sequence looks correct for valid canonical states. Slot generation includes configured teams even when their lineup is missing, preventing those teams from silently disappearing from readiness checks.
- The changed unfinished-at-freeze fixture and tied-through-T2 expectation are appropriate. Missing regressions include findings 1–4 and an early decision reversed by a correction before freeze.

**Verification**

- `npm test`: **290 passed, 0 failed, 4 skipped** on rerun.
- Local PostgreSQL port `54329` was reachable. `npm run test:db` could not complete because the sandbox blocked PostgreSQL control/log access.
- `npm run build` was blocked writing `.next/trace`.
- Escalation attempts returned **“approval request failed.”**
- Phone layout and assistive-technology behavior were not verified in a browser.
- No repository files changed. I did not inspect `.next`, `node_modules`, or `out`.

**Verdict: ready after fixes.** Findings **1–3 block merge**.

## Fixes (Claude, 2026-12-24; `ow-tiebreak` after merging `main`)
`main` had reworked the Scoreboard page (scoring periods, projections, win chance), so `ow-tiebreak` merged `main` and the badges were rebuilt on the new page.
1. **Fill in** now adds only suggestions that fit: `addSuggestedPairs` in `lib/matchupRules.mjs` keeps every pairing already in the form and fills free slots with unpaired teams. Button text says existing pairings stay. Test in `tests/bracket.test.mjs`.
2. **Provisional bracket scores** now use the recorder's own slot states (`fantasy_slot_states`, via `partsByTeam` in `lib/bracket.mjs`) and `decideFromParts`: a missing box score or lineup is review, an unfinished slot waits, and no data is read as a completed zero.
3. **Badges match the recorder.** `starterSummary` adds `ready`, `complete` and `ended`: a slot is done only when its game is final with a box score, or (after the window ends) it has no game or the game is off. Final without a box score waits while the window is open and is review once it has ended. `clinchedSide` and `overallWinners` use these.
4. **Frozen windows use what was recorded** (`lib/scoreboardBadges.mjs` `windowBadges`): W from the recorded or overridden result, OW from the recorded score rows; a later stat correction cannot change them. Other windows use the live calculation. A failed read falls back to live.
5. **OW only in the regular season in the database too:** `fantasy_results_capture` writes NULL OW for Christmas and playoffs (SQL change, not yet applied in Supabase), and Admin → Weeks shows `(OW)` only for regular windows.
6. **Zero-score exception removed:** an all-zero week still has an OW, decided by T1, then T2, like any tie.
Open for Andrew: whether a commissioner PIN holder may see the bracket results on `/commissioner` (left as is).
Verification after the fixes: `npm test` 322 pass; `npm run test:db` 367 pass with 2 browser tests that failed once while the whole suite ran and passed on rerun (timing under load); build compiled.

## Re-review (Codex, 2026-12-24, on 9fcfd733)

**Verdict: needs fixes.** Reviewed `main...ow-tiebreak` at `9fcfd733`. No files changed.

| Earlier finding | Status | Evidence |
|---|---|---|
| 1. Fill-in removes saved pairings | **Fixed** | `lib/matchupRules.mjs:88` preserves existing slots and adds only unpaired teams to empty slots. Regression covers the original mixed-pairing scenario. |
| 2. Provisional bracket treats incomplete scores as final | **Fixed** | `lib/bracketData.js:49` reads canonical `fantasy_slot_states`; `partsByTeam` preserves review/waiting precedence and `decideFromParts` decides the result. |
| 3. Badges contradict recorder | **Partly fixed** | `lib/scoreboardFocus.mjs:50` still treats non-null points as proof of a final box score. But `db/schema.sql:919` supplies `COALESCE(pg.pts, lpg.pts)`. A Final game retaining live points while its box score is missing can still produce W/OW; the recorder waits or requires review. Explicitly selected postponed games also remain unfinished here until the window ends, while SQL treats them as final immediately. |
| 4. Frozen results and overrides ignored | **Partly fixed** | Frozen reads now preserve recorded winners/OW. However, `app/scoreboard/page.jsx:115` discards every **unfrozen** result, including member overrides. If Andrew overrides a live 80–70 result to the trailing team, the scoreboard still awards W to the leader. Lines 120–123 also fall back to recalculating frozen outcomes after a read failure. |
| 5. Christmas/playoffs receive OW | **Fixed** | `db/matchup-results.sql:256` writes NULL outside regular season; `app/admin/weeks/ResultsSection.jsx:72` guards the display. Per your update, capture SQL is already applied. |
| 6. Zero-score OW exception | **Fixed** | `overallWinners` no longer excludes zero. JavaScript and database regressions cover all-zero starter totals decided by T1. |

Additional problem introduced by the frozen-result fix:

- **P2 — A recorded win transfers to a different opponent.** [lib/scoreboardBadges.mjs:20](<C:/Users/AndrewBreedlove/Documents/VS code/frankiefidleristheman/lib/scoreboardBadges.mjs:20>) reduces recorded matchup results to team IDs without checking the displayed pairing. If frozen `1v2` records team 1 winning, then a backend correction pairs `1v3`, the retained old result gives team 1 a W on `1v3`, even when the new pairing’s recorded result requires review. Reproduced directly. Match recorded results to each displayed pair.

The commissioner PIN permission question remains unresolved; access checks are present, but the documented scope still does not explicitly include bracket-result reads.

`npm test`: **300 passed, 1 failed, 4 skipped**. The failure was browser startup denied temporary-directory creation. Database suites and build were not run.

Automatic approval review rejected the outside-sandbox test retry with **“approval request failed.”**

## Fixes after the re-review (Claude, 2026-12-24)

- **Badges vs recorder:** the Scoreboard now reads `player_games` for each final lineup game and sets `has_box`; a Final game with only live-feed points waits (review once the window ends). The box score is matched by player and tip day, one day either side. Still conservative: a specified (saved game 2+) postponed game waits for the window to end here, while the recorder counts it final at once, because lineup rows do not carry the saved game. The W appears later than the recorder, never contradicts it.
- **Overrides on live windows, read failures:** a member override now applies to live windows. A frozen window whose record cannot be read shows no badges rather than a recalculation.
- **Wrong opponent:** recorded results are matched to each displayed pairing, so an old 1v2 win never shows on 1v3.
- Tests: 4 new in `tests/scoreboardBadges.test.mjs`. `npm test` 326 pass, `npm run test:db` 373 pass, build compiled.
