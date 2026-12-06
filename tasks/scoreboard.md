# Plan: Phone-first league scoreboard

Status: phase 1 and the computer layout merged and pushed 2026-11-30. Phases 2 and 3 and review still open.
Andrew approved building without a plan check.
Builder: Claude. Reviewer: Codex.

## Phase 1 result
- Matchups start closed; opening one shows mirrored players with opponent, tip time or status, and points.
- Starter average (confirmed rule) is on each closed card. Live clock text now reads as live; it previously showed as upcoming.
- Headshots were dropped to fit phones. Long opponent names are cut off with an ellipsis.
- `fantasy_lineup_details` now returns `is_home` and `played` (applied to the database).
- Checked at 360px and 390px, signed in and signed out; sample data used for final scores.
- Not yet checked: a real live game, and whether an open matchup stays open through a live refresh.

## Computer layout (2026-11-30)
- Andrew liked the phone layout but not the single column on computers, and chose all four matchups open in a 2x2 grid.
- CSS only (`Scoreboard.module.css`), using `::details-content`; browsers without it show closed cards that open on click.
- Checked in Chrome at 1100px and 1366px; phone layout unchanged at 390px.

## Left to play and live icon (2026-12-05)
- Each closed card shows `N left` under the average: starters (not T1/T2) whose game is upcoming or live.
- A pulsing dot sits beside a team code when any of its seven lineup players is in a live game.
- The "N live" label on the scoreboard counts distinct live games among the lineup players shown, not every live game the collector sees.
- Open: a starter who is live counts as left; the dot also lights for a live T1/T2. Checked in the sample view at 360px; not yet on a real live game.

## Goal
A league member can read every score on a phone, then open any matchup to see who has scored, who is left and whom each player is playing.

## Confirmed (2026-11-30)
- Mostly used on phones. Designed for the whole league.
- Show each player's opponent.
- Starter average divides by starters who have played.
- Weekly score is the starting five only; T1 and T2 only break ties.
- The scoreboard is public after the draft: no private links or "B Town Sparties" for signed-out visitors.

## Problems today (checked 2026-11-30)
- At a 390px screen the page is about 850px wide: the week controls (590px) and the site menu (505px) overflow.
- Each matchup card is about 570px tall on a phone, with opponents stacked.
- Scores sit in small rows; points share the Game column; opponents are missing from the grid.
- The single-matchup view repeats the opponent and drops the tip time.

## Proposed layout

```
 Round 1 · Nov 30 - Dec 6          [v]

 THIS WEEK (OW race)
 1 MB       47      5 Len      31
 2 AS       44      6 DD       28
 ...

 +----------------------------------+
 | AS    44          39    BJ       |
 | 2 left   14.7 avg   3 left       |
 +----------------------------------+
   tap to open
 +----------------------------------+
 | Vokietaitis   C       Iwuchukwu  |
 | vs LOU              vs UMass Low.|
 | Final     18     9     Live      |
 | Koehler       F       Singleton  |
 | vs TCU                vs Alcorn  |
 | Sat 2:00   --    11    Final     |
 |  ...                             |
 | ------- Tiebreakers -----------  |
 | Hubbard      T1       Thomas Jr. |
 +----------------------------------+
```
Numbers are made up. Matchups start closed so all four fit on one screen.

## Phases
1. **Readable on a phone:** fit the menu and round picker to the screen (one picker, updates on selection); score cards that open; mirrored player rows with opponent ("vs" or "@"), tip time or status, and points in their own place.
2. **League context:** eight-team weekly ranking; starters left; starter average; tiebreakers set apart and marked when a matchup is tied.
3. **Tidy up:** remove repeated text; make the live label count only games with lineup players.

## Technical notes
- `app/scoreboard/page.jsx`, `app/globals.css`; the menu change affects every page, so check others.
- `fantasy_lineup_details` needs home/away and whether the player has played.
- Opponents without a stored abbreviation show long names (for example `UMass Lowell River Hawks`); shorten them.
- "Left" means a starter has not played and still has a game that can be played. A starter whose games are all over without playing is not left.
- Expanding a matchup should survive the live refresh.
- Local sample view: `/scoreboard?sample=scoreboard`; update the sample to match.

## Done when
- No sideways scrolling at 360-430px, signed in or out.
- Four closed matchups fit on one phone screen or nearly so.
- Opponent, status and points are visible for all seven slots in an open matchup.
- Totals exclude T1 and T2; the average matches the confirmed rule.
- `npm test`, `npm run test:py` and `npm run build` pass.

## Answers (2026-11-30)
1. Matchups start closed.
2. Ship phase 1 for the start of the season.

## Review findings

### Codex review — 2026-12-01

Reviewed `main` at `aa19885b0423f002583c94d7db481539bd1084c6`, comparing `9924f4b2..aa19885b` (phase 1, desktop layout and opponent abbreviations). The changed scoreboard source and tests match that ref. Unrelated local edits were present and left untouched.

What this change does: replaces the wide scoreboard with compact matchup cards that open on phones, and shows four expanded matchups in a desktop grid. Each player has opponent, game status/time and points; card totals use starters only and averages count starters marked as having played.

#### Must fix

1. **P2 — A failed lineup-details read becomes a false zero score.** `app/scoreboard/page.jsx:62-67,104-111`; `lib/queries.js:626-637`; `lib/scoreboardFocus.mjs:43-47`.
   - **What this is:** The cards now calculate their totals exclusively from `fantasy_lineup_details`; previously the score came from the separate `fantasy_lineup_scores` query.
   - **Problem:** The details reader returns `[]` on a Supabase RPC error. For a team with saved scoring results, a transient failure therefore renders `0` and can highlight its opponent as leading. This is indistinguishable from a genuinely empty lineup. An in-memory probe of the actual reader with a simulated RPC error confirmed the zero result without contacting the database.
   - **Fix:** Preserve the difference between a failed read and a successful empty result, and show an unavailable/retry state instead of a numeric score on failure. Keeping the independent scores query is another option, but its failures also need an explicit unavailable state. Add a regression case for a failed details read when the team has scored.
   - **If we skip it:** A data-loading failure can publish an incorrect league score.

#### Should fix

2. **P2 — The average test does not catch counting starters who have not played.** `tests/scoreboardFocus.test.mjs:38-47`; `lib/scoreboardFocus.mjs:46`.
   - **What this is:** The new participation count controls the confirmed starter-average rule.
   - **Problem:** The fixture has two played starters and two unplayed starters. Replacing `row.played` with `!row.played` in memory still passed all six scoreboard tests: either count is two. The test therefore cannot reject the opposite of the required rule. This is a gap in the new tests, not a claim that the current implementation uses the wrong predicate.
   - **Fix:** Add an unequal-count fixture, such as one played starter scoring 20 and four unplayed starters, expecting an average of 20. Also cover a starter who played but scored zero, so points alone cannot determine participation.
   - **If we skip it:** A scoring-average regression can pass the current test suite.

#### Scope and verification

- Phase 1 source review: all seven slots render opponent, status/time and separate points; starter totals exclude T1/T2. The SQL participation flag matches the existing default-game participation rule. The public scoreboard adds no private links or private product name.
- Phase 2 remains open for the eight-team weekly ranking, starters left and tied-matchup emphasis. Phase 3's lineup-only live-game count remains open. These are planned follow-ups, not regressions attributed to the shipped phase 1 work.
- `npm test`: **74 passed**. `npm run test:py`: **36 passed**. `npm run build`: **passed**.
- The mutation check used in-memory copies only; no source or test files were modified. The simulated RPC failure used a stub, with no network or database access.
- **Not checked:** browser connection unavailable (browser discovery returned no available browser), so no independent phone/desktop layout, signed-in/out visual, real-live-game or open-card-through-refresh verification. The existing sample still contains final/no-game states rather than live/upcoming examples. SQL was inspected but not executed against a database.
- Only this task file was edited for the review. No application code, imports, migrations or stored data were changed.

**Verdict:** Fix finding 1 and strengthen the average test in finding 2; retain phases 2 and 3 as open work. Visual and live-refresh acceptance checks still need browser verification.
