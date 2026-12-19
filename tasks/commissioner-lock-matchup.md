# Plan: the commissioner lock must also stop saves on the Matchup page

Status: BUILT on branch `matchup-commissioner-lock` (local only, 2026-12-19). `db/matchup-team-lineup-save.sql` is NOT applied to Supabase yet: apply it BEFORE this code is deployed, or team saves from /matchup fail until it exists. Codex plan check and review still pending. Source: `tasks/audit-access.md` finding M2 (confirmed by tracing the code).
Process (AGENTS.md): lineups + database change = full process. Plan (Claude) -> plan check (Codex) -> Andrew approves -> build (Claude, branch `matchup-commissioner-lock`) -> review (Codex) -> fix -> Andrew approves the merge.

## The problem
`AGENTS.md`: the `/commissioner` page has its own permanent lock per scoring window (`fantasy_window_locks`): the "Lock week" button, or automatically at the first tip-off of any player in a saved lineup. A locked window is read-only there; corrections go through the back end.
`/matchup` does not know about that lock. `saveLineup` (team mode) and `copyProposalToTeam` in `app/matchup/page.jsx` upsert `fantasy_lineups` straight through the service role and check only the 1:00 PM ET start-date lock (`isLineupLocked`). Consequences:
1. "Lock week" pressed on `/commissioner`, then Andrew or Sam saves on `/matchup` anyway: the locked lineup changes.
2. A window whose first tip is before 1:00 PM (for example noon) auto-locks on `/commissioner`, but `/matchup` accepts saves until 1:00 PM.
3. The Matchup upsert does not set `created_at`, which `/commissioner` uses as its optimistic-concurrency version. A stale `/commissioner` form can then overwrite a Matchup save with no conflict warning.
Only members can trigger this (not an outside attack), but it breaks a documented rule and can change a lineup after games have started.

## Goal
Official (team) lineups follow one lock rule no matter which page saves them: a window locked on `/commissioner` (manual or tip-off) refuses team-lineup saves from `/matchup` too, the Matchup editor shows why, and both pages keep each other's version in step.

## Design (recommended)
- **One database function does the team save.** New `matchup_save_team_lineup(p_season, p_season_type, p_week, p_team, p_lineup JSONB)` (SECURITY DEFINER, `search_path` pinned, service role only, same REVOKE/GRANT pattern as `db/commissioner-lineups.sql`). Under the same per-window advisory lock it: calls `commissioner_sync_lock(...)` and returns `{ok:false,error:'locked'}` if locked; otherwise upserts the lineup and sets `created_at = clock_timestamp()`; returns `{ok:true,version}`. Last write wins (no expected-version check), as the Matchup page works today, but the new `created_at` makes a stale `/commissioner` form report a conflict instead of silently overwriting.
- **`saveLineup` (team mode) and `copyProposalToTeam`** call that function instead of `fantasy_lineups.upsert`. The existing 1:00 PM ET check stays first. A locked result maps to a new `save_error=commissionerlocked` message ("This window is locked on the commissioner page; corrections go through Admin or the importer").
- **Matchup page display:** read the window's lock (via `commissioner_sync_lock`, as `/commissioner` does on load, so a due automatic lock is recorded) and treat the editor as read-only for team mode when it is locked, with a banner that says which lock applies (1:00 PM start-date lock, or commissioner lock and when).
- **Not a trigger on `fantasy_lineups`.** A trigger would also block the sanctioned corrections (Admin, SQL, `python/import_lineups.py`, which syncs locks itself). The function keeps those paths working.
- **Proposals** (`fantasy_lineup_proposals`) stay under the 1:00 PM lock only; they are personal drafts, not official lineups (see open question 1).
- **Admin CSV import** (`app/admin/import`) writes `fantasy_lineups` directly and is a member-only correction path; leave as is, but note in `docs/season.md` that it bypasses both locks by design.

## How we will know it works
Tests (JS with stubs, and DB tests on the local disposable PostgreSQL like `tests/game-date-sync.test.mjs`):
1. DB: a manually locked window refuses `matchup_save_team_lineup` and leaves the saved lineup unchanged.
2. DB: a window whose first saved player's tip-off has passed (before 1:00 PM) records a tip-off lock and refuses the save.
3. DB: an unlocked window saves, and `created_at` changes on every save; `commissioner_save_lineup` with the old version then returns `conflict`.
4. DB: the function is not executable by `anon`/`authenticated`.
5. JS: `saveLineup` team mode and `copyProposalToTeam` redirect with `commissionerlocked` when the function says locked, still require a member, still refuse an unknown window and the 1:00 PM lock, and do not call the upsert directly.
6. JS: proposal saves are unaffected by a commissioner lock.
7. Added to `tests/commissioner-authorization.test.mjs` as needed. `npm test`, `npm run test:db`, `npm run build` pass.
Manual check (Andrew): lock a test window on `/commissioner`, then try to save the team lineup on `/matchup`: refused with the right message; the editor is read-only.

## Steps
1. SQL: write `db/matchup-team-lineup-save.sql` (new function, grants). Do not apply yet.
2. Add the DB tests (red), then the function (green) on the local test database.
3. Update `saveLineup` and `copyProposalToTeam`; add the error message mapping.
4. Read the lock in the Matchup page and show the read-only state and banner.
5. Update `AGENTS.md` (Lineups: the commissioner lock applies to every team-lineup save, Matchup page included) and `docs/season.md`.
6. Run `npm test`, `npm run test:db`, `npm run build`; commit on the feature branch; ask Andrew before applying the SQL to Supabase.
7. Review by Codex (task-file findings), builder fixes, Andrew approves merge and push.

## Open questions for Andrew
1. Should the commissioner lock also stop **proposal** saves on `/matchup`? Recommended: no. Proposals are drafts and only the 1:00 PM rule applies.
2. Lock banner wording and the new error text: the draft above is fine?
3. Should Andrew and Sam be able to override a commissioner lock from `/matchup` (a "member override")? Recommended: no. Corrections stay in Admin, SQL or the importer, as `AGENTS.md` says.
4. Timing: build before the Dec. 21 first lock (Monday 1:00 PM), or after? The gap needs a locked window plus a member saving over it, so it is low risk in the next few days; it can follow the Monday lock.

## Plan check (Codex adds gaps and risks below; no code changes)
(empty)

## Review findings (added after the build)
(empty)

## Build notes (2026-12-19)
- Answers used: proposals stay under the 1:00 PM rule only; no member override of the commissioner lock; wording as drafted.
- Added `db/matchup-team-lineup-save.sql` (function `matchup_save_team_lineup`, also refuses an incomplete or duplicate lineup as `invalid`), `tests/matchup-team-lineup-save.test.mjs` (5 database tests), `tests/matchup-actions.test.mjs` (5 tests). `app/matchup/page.jsx`: `saveLineup` (team mode) and `copyProposalToTeam` call the function; the page asks `commissioner_sync_lock` and shows the team view read-only with its own message; error text `commissionerlocked`.
- Results: `npm run test:db` 324 pass, 0 fail, 0 skipped; `npm run build` compiles.
- Deploy order: 1) Andrew approves, 2) apply the SQL in Supabase, 3) merge and push the code. If the code ships first, every team-lineup save from /matchup returns "Unable to save".
- Not changed: Admin CSV import and `python/import_lineups.py` still write lineups directly (sanctioned corrections).
