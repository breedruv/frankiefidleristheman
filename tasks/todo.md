# To-do (ordered)

Rule: one **Current task** at a time. New ideas go to **Later**, not into the current task. If something time-sensitive interrupts: commit work in progress to its feature branch with a `WIP:` message, add a line under **Paused** (reason + exact next step), do the urgent task on its own branch, then resume the paused task before anything new.

## Current task
**Christmas bracket suggestions and early decision (slice B)** on branch `christmas-bracket-b` (not merged): bracket logic, `/commissioner` suggestions, early-decision rule (function applied in Supabase 2026-12-19), scoreboard W/OW badges. Still to do: current-matchup choice using AS's real tournament losses, the no-write test for public pages, Codex review, Andrew approves the merge. Done when: Round 4 suggestions show correctly on `/commissioner`, the tests and build pass, and Codex has reviewed.

Just finished: commissioner lock on `/matchup` (merged), Monday-readiness assignment for the collector PC (pushed; waiting for the PC session and a collector restart).

## Paused
(none)

## Next, in order
0. **Scoreboard and bracket follow-ups** (Andrew, 2026-12-19), each its own task, in this order:
   - **A. (built on branch `ow-tiebreak`; SQL applied in Supabase 2026-12-19; branch not merged) OW tie goes to tiebreakers** like a normal game (rule change: `AGENTS.md`, `fantasy_results_capture`/OW SQL, JS, scoreboard). Open: three or more tied teams, and a tie through T2.
   - **B. Game context labels** ("Winners bracket final", "Losers bracket", Round 6 final and so on) on Christmas games, from `lib/bracket.mjs`.
   - **C. Who plays next** on the scoreboard and Matchup page: the next scheduled opponent, including idle teams waiting for a bracket slot.
   - **D. Bracket view** page for the Christmas Tournament (part of the Christmas Tournament page).
1. **Submit from `/matchup` and the Christmas/Regular overlap** (`tasks/matchup-submit-and-overlap.md`): after the commissioner-lock plan, which it builds on. Plan written; Andrew approves first.
2. Collector PC: confirm the date check after the 4 AM and 5 AM runs on the new code; make `collector\setup.ps1` work from a git clone, or document the manual steps (`docs/collector.md`).
3. Claude agents: try `frontend`, `backend`, `qa-reviewer` in a fresh session; add `draft` and `roster` later.
4. **Projections on /matchup** (`tasks/projections-matchup.md`): table, CSV import, AS-only display.
5. Notification center slices B (more categories) and C (always-on alerts to both members).
6. Agents `draft` and `roster`, once the first three prove useful.
7. Matchup results slices B and C (`tasks/matchup-results.md`).

## Later (do not start until the above is done)
- **Our team's submissions on the commissioner tab, plus the Christmas/Regular overlap** moved to Next (item 1): `tasks/matchup-submit-and-overlap.md`. Answered 2026-12-19: Save and "Submit for Week X" on `/matchup`; only submitted A/S lineups on `/commissioner`; commissioner needs an easy way to handle teams that use the same lineup in both competitions.
- Christmas Tournament page and Regular Season page with standings.
- Remove the unused exhibition switches; confirm Supabase Auth URLs.
- Scheduled (unattended) agents, such as a collector health check.
- Off-season: team numbers (`tasks/team-ids.md`), draft rebuild, wider sign-in and notifications beyond Andrew and Sam.

## Bottom of the list: connect the ML model
Blocked until there is a direct connection to the 24/7 PC. Open questions: what the model is built with, its inputs, whether it already outputs a prediction per player per game, and how the trained model and a `predict` script reach the 24/7 PC (plan: the separate `College-Basketball` repo, collector does `git pull` then predicts after the 5am ET schedule refresh and after an injury change for a rostered player). Until then, projections come from the CSV import in `tasks/projections-matchup.md`.
