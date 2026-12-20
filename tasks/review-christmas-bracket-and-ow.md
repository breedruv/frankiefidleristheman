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
(Codex adds findings here.)
