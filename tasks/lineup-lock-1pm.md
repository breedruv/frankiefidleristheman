# 1:00 PM lineup lock (Matchup page)

Builder: Claude. Plan check and reviewer: Codex. Status: built on branch `lineup-lock-1pm` (2026-12-18); tests and build pass; awaiting review.

## Decisions (Andrew, 2026-12-18)
- The 1:00 PM ET rule applies only to lineups saved by signed-in members on the Matchup page, and only to future saves.
- `/commissioner` is excluded: it keeps its own lock (`fantasy_window_locks`, "Lock week" or first tip-off of a saved player).

## What exists today (read from the code)
- `app/matchup/page.jsx`: `isLockedGame` locks a player 1 hour before that player's own game, or when the game is live or final. `getLockedPlayerIds` feeds `LineupSelector`, which only disables the selects in the browser.
- The `saveLineup` Server Action has no lock check at all. A locked slot is protected only by hidden form fields, so the lock is not enforced on the server.
- Two save modes: `team` (official lineup, `fantasy_lineups`) and `proposal` (a member's personal draft, `fantasy_lineup_proposals`).

## Success
- A save on the Matchup page after 1:00 PM ET on the window's first tip-off day is refused on the server, with a clear message.
- A save before that time works as now.
- Lineups already saved are not touched or re-checked.
- `/commissioner` saves behave exactly as before.
- The Matchup page tells the member the lock time (for example "Lineups lock Mon 1:00 PM ET").

## Steps
1. `lib/lineupLock.mjs`: pure function `lockInstant(window)` = 1:00 PM America/New_York on the Eastern calendar day of the window's first tip-off (use `fantasy_weeks` start date; Christmas Round 1 = Nov. 30 at 1:00 PM). Handle daylight saving.
2. Server check in `saveLineup`: refuse for everyone when now is past the lock instant.
3. Remove the per-player 1-hour lock in `page.jsx`, and the "Players lock 1 hour before tip-off" text; show the new lock time and a locked/unlocked state instead. Past the lock, render `LineupSelector` read-only (all selects disabled, save button hidden) instead of hiding it.
4. Tests: lock instant (normal day, DST change, Christmas Round 1), server refusal after the lock, success before, `/commissioner` path unchanged.
5. `docs/season.md`: replace the old 1-hour rule text. Remove this item from "Still to build" in `AGENTS.md`.
6. Run `npm test` and `npm run build`.

## Andrew's answers (2026-12-18)
1. The lock blocks everyone on the Matchup page after 1:00 PM ET, Andrew and Sam included. `/commissioner` has its own lock and is unaffected. Late corrections go through the back end (SQL, importer; run `SELECT commissioner_sync_all_locks();` first).
2. Already-saved lineups are left as they are.
3. After the lock the editor stays visible, read-only.

## Still to check (Codex plan check)
- Both save modes (`team` and `proposal`) are blocked after the lock. Confirm the proposal block is wanted, since proposals are personal drafts.
- The importer and Admin keep working after the lock.

## Review findings (2026-12-18, qa-reviewer trial) and fixes
1. A save for a week missing from `fantasy_weeks` was not refused. Fixed on `lineup-lock-fix`: it goes back with "week".
2. The rule is the window's start date, not the first tip-off. Andrew confirmed the start date; wording fixed in `AGENTS.md`.
3. Proposals are blocked after the lock as well (Andrew's answer: the lock blocks everyone). Importer and Admin after the lock are still untested.
4. Trailing space in the "incomplete" message fixed.
Not covered: no automated test of the `saveLineup` Server Action itself (it is inline in `page.jsx`); the lock functions are tested in `tests/lineupLock.test.mjs`.
