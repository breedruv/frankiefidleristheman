# To-do (ordered)

Rule: one **Current task** at a time. New ideas go to **Later**, not into the current task. If something time-sensitive interrupts: commit work in progress to its feature branch with a `WIP:` message, add a line under **Paused** (reason + exact next step), do the urgent task on its own branch, then resume the paused task before anything new.

## Current task
**Commissioner lock on the Matchup page** (`tasks/commissioner-lock-matchup.md`): plan written, waiting for Andrew's approval and the Codex plan check. Done when: a window locked on `/commissioner` refuses team-lineup saves on `/matchup`, the editor shows why, and the tests pass.

Just finished: notification center slices A, B and C (digest, lineup reminder, always-on alerts), projections table and display, access and security audit pass 1, home and `/matchup` page reviews, `audit-fixes-1` (merged and pushed).

Done 2026-12-19: 1:00 PM lineup lock; game-date sync (triggers live, 0 mismatches); Claude agents; Matchup page fixes; ops channel; collector PC updated and running from a git clone (report on `collector-ops`).

## Paused
(none)

## Next, in order
2. Collector PC: confirm the date check after the 4 AM and 5 AM runs on the new code; make `collector\setup.ps1` work from a git clone, or document the manual steps (`docs/collector.md`).
3. Claude agents: try `frontend`, `backend`, `qa-reviewer` in a fresh session; add `draft` and `roster` later.
4. **Projections on /matchup** (`tasks/projections-matchup.md`): table, CSV import, AS-only display.
5. Notification center slices B (more categories) and C (always-on alerts to both members).
6. Agents `draft` and `roster`, once the first three prove useful.
7. Matchup results slices B and C (`tasks/matchup-results.md`).

## Later (do not start until the above is done)
- **Our team's submissions on the commissioner tab** (added 2026-12-19, needs a short plan first; touches lineups, so full process). Andrew wants A/S's own lineup submissions to be available on `/commissioner`. Open questions to settle before planning: (1) does `/commissioner` already let a member save the A/S lineup like any other team, and the gap is that the Matchup-page proposals and A/S lineup do not appear or cannot be sent from there? (2) should Andrew's and Sam's proposals show on `/commissioner` so one can be chosen as the A/S lineup? (3) does it replace saving the A/S lineup on `/matchup`, or sit beside it? Related: `tasks/commissioner-lock-matchup.md` (one lock rule for both pages).
- Christmas Tournament page and Regular Season page with standings.
- Remove the unused exhibition switches; confirm Supabase Auth URLs.
- Scheduled (unattended) agents, such as a collector health check.
- Off-season: team numbers (`tasks/team-ids.md`), draft rebuild, wider sign-in and notifications beyond Andrew and Sam.

## Bottom of the list: connect the ML model
Blocked until there is a direct connection to the 24/7 PC. Open questions: what the model is built with, its inputs, whether it already outputs a prediction per player per game, and how the trained model and a `predict` script reach the 24/7 PC (plan: the separate `College-Basketball` repo, collector does `git pull` then predicts after the 5am ET schedule refresh and after an injury change for a rostered player). Until then, projections come from the CSV import in `tasks/projections-matchup.md`.
