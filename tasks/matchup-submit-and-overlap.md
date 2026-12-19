# Plan: submit A/S's lineup from /matchup to the commissioner, and manage the Christmas/Regular overlap

Status: PLAN, awaiting Andrew's approval. No code written. Needs the full process (lineups, locks, database change, new buttons): plan (Claude) -> plan check (Codex) -> Andrew approves -> build (one tool, feature branch) -> review (the other tool) -> Andrew approves merge and push.
Depends on `tasks/commissioner-lock-matchup.md`: build that first. Both parts below reuse its single lock-checked save function.

## Confirmed by Andrew (2026-12-19)
- A/S's lineup goes from the `/matchup` tab to the `/commissioner` tab without copy and paste.
- Only submitted A/S lineups appear on `/commissioner`. Andrew's and Sam's proposals do not.
- `/matchup` has two buttons: **Save** and **Submit for Week X**.
- Also to solve: the Christmas Tournament and the Regular Season overlap, and most teams use the same lineup for both, so the commissioner needs an easy way to manage them.

## Part 1: Save and Submit

### Today
- `/matchup` has a Proposal view (one per member, `fantasy_lineup_proposals`) and a Team Lineup view that saves straight to `fantasy_lineups` (the official lineup `/commissioner` reads), plus "Copy proposal to Team Lineup".
- So "submit" already exists in disguise: saving the Team Lineup view or copying a proposal writes the official row. It is not labeled as a submission, has no record of who sent it, and (audit M2) ignores the commissioner lock.

### Design (recommended)
- **Save** = keep a working draft. Saves to the member's proposal (as today). Never touches the official lineup. Always allowed until the 1:00 PM ET lock.
- **Submit for Week X** = send this lineup as A/S's official lineup. Writes `fantasy_lineups` through the lock-checked database function from the commissioner-lock plan (refused when the commissioner lock or the 1:00 PM lock applies). A/S is forced on the server (the form's team id is ignored; this also closes audit L3). Asks for confirmation when it replaces an already submitted lineup, naming who submitted it and when.
- **Submitted status** on `/matchup`: "Submitted for Week X by Andrew, Sat 3:12 PM ET", read-only after a lock. Needs two new columns on `fantasy_lineups`: `submitted_by` (Andrew/Sam) and `submitted_at`, set by the function. Existing rows stay NULL ("entered by the commissioner or importer").
- **The separate Team Lineup view goes away** (it becomes the "Submitted" status plus the Submit button), so there is one way to change the official A/S lineup from `/matchup`.
- **On `/commissioner`:** the A/S row shows "Submitted from Matchup by <member>, <time>" and loads like any saved lineup. The commissioner (or a member) can still edit it there until the commissioner lock, as for every team; the version stamp makes a later submit from `/matchup` show a conflict rather than silently overwrite, and vice versa. Proposals never appear there.
- Submitting also records a notification-free audit trail only (no new push); the lineup reminder (`lineup-reminder`) already stops once a lineup is complete.

### Tests
Submit refused when locked (either lock), A/S forced server-side, member required, `submitted_by`/`submitted_at` set, replacing asks for confirmation (client) and still works (server), Save never writes `fantasy_lineups`, proposals never loaded by `/commissioner`.

## Part 2: Christmas/Regular overlap

### The facts (`data/fantasy-import-2026/fantasy_weeks.csv`)
These windows have identical dates, so one set of games is scored twice (once per competition):
| Christmas | Regular | Dates |
|---|---|---|
| Round 4 | Week 1 | Dec. 21-31 |
| Round 5 | Week 2 | Jan. 1-3 |
| Round 6 | Week 3 | Jan. 4-10 |
| Round 7 (only if needed) | Week 4 | Jan. 11-14 |
Each window has its own matchups (tournament bracket versus regular pairing), its own lineup rows (`season_type`, `week`) and its own lock (`fantasy_window_locks`). Most teams enter the same seven players for both, so the commissioner enters everything twice, and the two copies can drift apart or lock at different times.

### Design (recommended)
- **Pairs come from the data, not a hard-coded list:** two windows overlap when `start_date` and `end_date` match across `season_type` (christmas and regular). Round 7 pairs with Week 4 only if the round exists.
- **One entry saves both.** On `/commissioner`, for an overlapping window a checkbox "Same lineup for Regular Week 1" (default on) saves both rows in one transaction. Untick it for a team that uses different lineups; the two rows are then independent.
- **Same on `/matchup`:** "Submit for Week X" also submits for the paired window, with the same checkbox.
- **Locks move together.** Locking one window of a pair (button or first tip-off) locks both, so the copies cannot diverge after games start. A team knocked out of the tournament (two losses) still has a Regular lineup; the Christmas copy is simply unused.
- **Matchups stay separate** (opponents differ by competition); the commissioner page keeps a Christmas/Regular switch for the opponent list and shows which competition each saved lineup counts for.
- **Scoring is unchanged:** each competition scores its own window; Christmas results still affect only the tournament.
- **Implementation shape:** the save function from the lock plan takes a list of windows and writes them under one advisory lock; the lock function locks every window in the pair. No new tables; the pair is derived at read time from `fantasy_weeks`.

### Tests
Pair derivation (dates match, Round 7 optional, no pair when dates differ), both rows written atomically, one failing write rolls both back, locking one locks both, the unticked box leaves the other window untouched, a locked pair refuses both, and the importer path still syncs locks.

## Open questions for Andrew
1. Is "Save" a private draft and "Submit" the official lineup (the design above)? Or should Save also update the official lineup?
2. Should the Team Lineup view on `/matchup` go away, replaced by the Submitted status? Recommended: yes.
3. Overlap default: same lineup in both competitions unless unticked. Right default?
4. Should locking one competition always lock its pair? Recommended: yes.
5. Can Sam submit A/S's lineup too, or only Andrew? (Both are full administrators today; recommended: both, with the "submitted by" record.)
6. Build order: commissioner-lock plan first, then this one. Before or after the Dec. 21 lock (Dec. 21 is also the first overlap window, Round 4 and Week 1)? For Dec. 21 the commissioner enters both by hand, as today.

## Plan check (Codex adds gaps and risks below; no code changes)
(empty)

## Review findings (added after the build)
(empty)
