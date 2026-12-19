# To-do (ordered)

Rule: one **Current task** at a time. New ideas go to **Later**, not into the current task. If something time-sensitive interrupts: commit work in progress to its feature branch with a `WIP:` message, add a line under **Paused** (reason + exact next step), do the urgent task on its own branch, then resume the paused task before anything new.

## Current task
1. **1:00 PM lineup lock** (BUILT and merged into `main` 2026-12-18, not pushed; Codex review still to do) (Matchup page currently locks each player 1 hour before tip). Must be done before the Dec. 21, 2026 window locks. Done when: lock is 1:00 PM ET on the window's first tip-off day, admin updates after lock still work, tests and build pass. See `AGENTS.md` (Lineups).

## Paused
(none)

## Next, in order
2. **Collector PC update** (`docs/collector.md`) and **game-date sync** (`tasks/game-date-sync.md`). The stored dates are corrected (2026-12-18); remaining: the collector copy and the database triggers.
3. **Claude agents** (`tasks/agents.md`): `frontend`, `backend`, `qa-reviewer` first.
4. **Projections on /matchup** (`tasks/projections-matchup.md`): table, CSV import, AS-only display.
5. **Notification center** (`tasks/notification-center.md`): Andrew and Sam only.
6. Agents `draft` and `roster`, once the first three prove useful.
7. Matchup results slices B and C (`tasks/matchup-results.md`).

## Later (do not start until the above is done)
- Christmas Tournament page and Regular Season page with standings.
- Remove the unused exhibition switches; confirm Supabase Auth URLs.
- Scheduled (unattended) agents, such as a collector health check.
- Off-season: team numbers (`tasks/team-ids.md`), draft rebuild, wider sign-in and notifications beyond Andrew and Sam.

## Bottom of the list: connect the ML model
Blocked until there is a direct connection to the 24/7 PC. Open questions: what the model is built with, its inputs, whether it already outputs a prediction per player per game, and how the trained model and a `predict` script reach the 24/7 PC (plan: the separate `College-Basketball` repo, collector does `git pull` then predicts after the 5am ET schedule refresh and after an injury change for a rostered player). Until then, projections come from the CSV import in `tasks/projections-matchup.md`.
