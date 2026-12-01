# Plan: Phone-first league scoreboard

Status: phase 1 merged and pushed 2026-11-30; computer layout built, waiting for approval to merge. Review still open.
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
(Codex adds findings here.)
