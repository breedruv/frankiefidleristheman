# Page review: `/matchup`

Reviewed 2026-12-19 by the qa-reviewer agent (read-only, code level; tests not run). Visual and mobile review not done. Nothing fixed yet; fixes wait for Andrew's approval.

## Summary
Access model is sound: the proxy requires a member for GET and POST, and both Server Actions re-check the member, the window and the 1:00 PM ET lock. The page never computes a weekly score. Real problems: roster ignores trades (High); no drafted-position warning and swaps can silently break the C/F/G rule; projections may hit the 1000-row cap; phase and week pickers fall out of step.

## High
**H1. Roster ignores trades** (confirmed by reading). `app/matchup/page.jsx:219-221`, `:235-254`. `teamPicks` is `draftState.picks` filtered to `team_code === "AS"`; `getFantasyRoster` only decorates those rows. `lib/effectiveRoster.mjs` `effectiveOwners` does the layering (used by `lib/commissionerData.js:62,133`). After a trade the traded-away player stays selectable (and can be saved) and the incoming player cannot be picked. Fix: `effectiveOwners(picks, moves, teams, selectedWeek.end_date)` then filter to A/S. Live trade rows not checked. Same defect as the home page (see `page-review-home.md` #1): fix once in a shared helper.

## Medium
**M1. No drafted-position warning; swaps break the rule silently** (confirmed). `app/components/LineupSelector.jsx:95-111`, `:78-83`; server action `page.jsx:63-64` checks only completeness and uniqueness. AGENTS.md says this page warns; no warning exists. Example: guard in T1, center in C; choose that center for T1 and `setSelection` moves the guard into C (line 106); no warning. Fix: after a swap compare each C/F/G slot's `drafted_position`, show a `role="alert"` warning (ideally refuse the swap), and compute a server-side warning too.

**M2. Projections may be truncated by the row cap** (plausible). `page.jsx:295-298`, `lib/projections.mjs`. Query has no order/limit/range; the table keeps every run (`db/player-projections.sql:10`). About 18 players x 3-4 games x daily runs passes 1000 rows in roughly two weeks, so the latest run can be dropped. Fix: a view or RPC with `DISTINCT ON (player_id, game_id)` ordered by `run_at DESC`, or order by `run_at desc` and page. Depends on the project's max-rows setting (not checked).

**M3. Phase and week pickers out of step** (confirmed). `page.jsx:369-383`. The week options list only the current phase, so switching Christmas to Regular and pressing Apply submits e.g. `season_type=regular&week=3`; if that week does not exist the page says "Select a scoring window" with Save enabled (server refuses). `playoffs` is handled in code but missing from the dropdown. Fix: drop `week` when the phase changes (default to that phase's current window); disable Save unless `selectedWeek` exists.

**M4. A database error blanks sections or crashes the page** (confirmed). `page.jsx:219`, `lib/draftState.js:13`, `lib/queries.js`. `getDraftState()` throws, so a Supabase error is a 500. Other queries return `[]` silently (empty roster, no message). `getFantasyWeekOptions` falls back to a hardcoded calendar on error (lock would use fallback dates; the save still checks the DB). Matchups/teams/week-games errors (`page.jsx:270-275`) are never inspected. Fix: an "unable to load" banner; wrap `getDraftState` in try/catch.

## Low
- **L1.** `save_error` from the URL indexes an object literal (`page.jsx:404-411`); `?save_error=constructor` renders a function as a child. Use a `Map` or `Object.hasOwn`.
- **L2.** Actions return silently with no Supabase or no member (`page.jsx:27-31`, `:115-117`); rarely seen since the proxy blocks non-members.
- **L3.** No concurrency guard; last write wins (`page.jsx:92-96`). Team-mode `fantasy_team_id` comes from the form and is not checked against A/S (members are administrators, acceptable).
- **L4.** "Auto (first game)" highlights game index 0 (`RosterGroup.jsx:184`, `LineupSelector.jsx:231`); the rule is first game actually played with DNP rollover, and a pin on game 1 counts as auto. Relabel "Auto (first game played)". `fantasy_pinned_game` / `fantasy_default_game` in the SQL were not traced against "game 1 means none".
- **L5.** Cancelled or postponed games are not filtered (`page.jsx:272-273`).
- **L6.** Accessibility: one `<label>` wraps both the player and game selects (same accessible name; add `aria-label="Center game"` etc.); every "Select" button reads just "Select" (`RosterGroup.jsx:185`).
- **L7.** Quick-add and "Select" stay enabled when locked (`LineupSelector.jsx:205`); local state only, Save disabled and the server refuses.
- **L8.** With no `fantasy_matchups` row the message says "Matchup scoring will appear once lineups are recorded" (`page.jsx:395-398`); say that matchups are not set.
- **L9.** About 8 sequential round trips before the parallel batch; `getNcaaTeams` loads all teams. Put independent calls in one `Promise.all` (`page.jsx:198-229`).

## Checked and fine
- Access: `requiresMember('/matchup')` for GET and non-GET; both actions check `currentMember()`, week and lock; proposals keyed by the session member, not form input.
- Lock: `lockInstant` 1:00 PM America/New_York on `start_date`, DST handled; unknown window refused (`:69`, `:127`); team save, proposal save and copy all re-check; after the lock selects are disabled with hidden inputs and Save/Copy disabled.
- Validation: all seven slots required and unique, enforced on the server.
- Scoring: the page computes no weekly score; T1/T2 are only slots.
- Dates and seasons: `game_date` (Eastern); stats ESPN 2027, fantasy 2026.
- Proposals: saved banner, copy-to-team and other-member reference slots work. Projections are advisory label text; a missing table or error shows nothing.

## Could not check
`fantasy_pinned_game` / `fantasy_default_game` SQL; live trade data; the PostgREST row cap; visual and mobile CSS; `npm test`; runtime behavior; `/api/player-detail` auth (used by `RosterGroup`); `getNcaaTeams` internals.

## Suggested fix order (before the Dec. 21 lock if approved)
H1 (shared trade-aware roster, also fixes home), M1 (position warning), M3 (pickers), M4 (error banner), M2 (projections view, needed before the ML PC loads daily runs), then the Low items.
