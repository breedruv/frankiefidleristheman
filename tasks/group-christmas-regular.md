# Plan: group the Christmas Tournament and Regular Season windows (Matchup and Scoreboard)

Status: step 1 (Scoreboard grouping) built on branch `scoreboard-grouped-windows` (2026-12-22), not merged; steps 2 and 3 still plan only. Builder: Claude. Reviewer: Codex. Full process (new layout on two pages; step 3 touches lineups).
Builds on `tasks/matchup-submit-and-overlap.md` (Part 2 already covers the lineup side of the overlap on `/matchup` and `/commissioner`). This plan adds the grouped view, and adds the Scoreboard, which that plan does not cover.

## Asked by Andrew (2026-12-21)
Group the Christmas Tournament weeks and the Regular Season weeks together on the Matchup pages, and on the Scoreboard too.

## Confirmed by Andrew (2026-12-21)
- Dates with no regular-season games (Rounds 1-3, Nov. 30-Dec. 20) show the Christmas games.
- Once the regular season starts and the competitions overlap, the **Regular Season shows first** and the Christmas Tournament second, because more people follow the regular season. This applies to the Scoreboard and the Matchup page, and replaces the earlier rule that put Christmas first while A/S was alive (`docs/season.md`).

## Scoreboard layout (Andrew liked the mockup, 2026-12-21 and 2026-12-22)
Checked against a throwaway HTML mockup with live numbers (not kept in the repo).
- **Picker:** one entry per period, e.g. "Dec 21 - 31 · Week 1 + Crose R4".
- **Computer, Regular Season section (first):** every matchup shows the full list of scores, as the Scoreboard does today: two cards across, each with the five starters (C, F1, F2, G1, G2), a "Tiebreakers (not in the score)" divider, then T1 and T2, with a team header (score, starter average, starters left, live dot).
- **Christmas section (second, in an overlap period):** collapsed by default to one line with the matchup and score ("AS 15 - SL", "Show scores"). A click opens the same full list. Collapsed on phones too, so an overlap week is not a long scroll.
- **Not collapsed:** a Christmas-only period (Rounds 1-3) shows the Christmas games open, since it is the only section.
- **Tournament status line** under the Christmas section, visible while it is collapsed: who is waiting (and why, e.g. "John B undefeated, in the final"; "MB in the losers bracket, plays the Round 4 winner") and who is out. This replaces "Eliminated" cards for teams with no game that round.
- Closed cards keep today's behavior on phones (tap to open).

## Facts (`fantasy_weeks`, 2026)
Four windows have the same dates in both competitions, so the same college games are scored twice:
| Dates | Christmas | Regular |
|---|---|---|
| Dec. 21-31 | Round 4 | Week 1 |
| Jan. 1-3 | Round 5 | Week 2 |
| Jan. 4-10 | Round 6 | Week 3 |
| Jan. 11-14 | Round 7 (only if needed) | Week 4 |
Rounds 1-3 (Nov. 30-Dec. 20) are Christmas only. Regular Weeks 5-15 and the playoffs stand alone. Today both pages choose one `season_type:week` at a time, so a member flips between two views of the same dates.

## Design (recommended)
- **A "scoring period" is the set of windows with the same start and end date.** Derived from `fantasy_weeks` at read time (no new table, no hard-coded list), the same rule as the overlap plan. Round 7 joins Week 4 only if the round exists. A period of one window looks exactly as it does today.
- **One picker entry per period.** Example: "Dec 21 - 31 · Crose R4 + Week 1". The current period opens by default, and so does its Regular window when the period overlaps. Old links (`season_type` and `week`, or `round=christmas:4`) still work: they open the period that contains that window.
- **Scoreboard:** one page per period. For an overlapping period, two sections, Regular first, each with its own heading and its own matchup cards: "Regular Season · Week 1" and "Jeff Crose Memorial · Round 4". The Christmas section is collapsed by default in an overlap period (see "Scoreboard layout" above). A period with Christmas only (Rounds 1-3) shows just the Christmas section, open. Each section reads its own lineups, so a team that entered different lineups for the two competitions shows each correctly. A team knocked out of the tournament appears only in the Regular section. Live count, "Today" highlight and the live dot count each game once across both sections.
- **Matchup page (display):** one period selector. For an overlapping period the header names both opponents, Regular first, for example "Regular W1: vs SL · Christmas R4: vs MB". The roster, game cells, KenPom and projections are shared (same dates, same games). The existing Christmas/Regular toggle stays, now only choosing which competition's lineup and opponent the editor is working on; it opens on Regular.
- **Matchup page (lineup editing):** "Same lineup for both" (default on) as in the overlap plan, Part 2. Not part of the first steps below.
- **Rules that do not change:** weekly score is the starting five only; OW (Overall Win) shows only in the Regular section and only once all eight teams have no starter left; Christmas results never touch the regular-season record or standings; each window keeps its own lock.

## Steps
1. **Scoreboard grouping** (read-only; no database change). A helper that groups `fantasy_weeks` into periods (tested), the picker, the two-section layout (phone first, then the two-column computer layout), old links. Lowest risk, so first.
2. **Matchup page grouping, display only:** period picker, header with both opponents, toggle kept. No change to saves.
3. **Same lineup for both** on `/matchup` and `/commissioner`, as already planned in `tasks/matchup-submit-and-overlap.md` Part 2 (needs its commissioner-lock function first).

## How we will know it works
- The Dec. 21-31 period opens one Scoreboard page with Round 4 and Week 1 sections; Rounds 1-3 and Weeks 5-15 look as they do now.
- A team with different lineups in the two competitions shows each lineup in the right section.
- OW appears only under Regular. Live and "N left" counts match the single-window numbers.
- Old Scoreboard and Matchup links still open.
- Tests: period grouping (dates match, Round 7 optional, no group when dates differ), link mapping, one-window periods unchanged.

## Open questions for Andrew
1. ~~Scoreboard order and phone length~~ Settled (2026-12-21/22): Regular first, Christmas second and collapsed under a tap.
2. **Matchup page:** keep the Christmas/Regular toggle and show both opponents in the header (recommended), or show both lineup editors one under the other.
3. ~~Teams out of the tournament~~ Settled by the mockup: no card for a team with no game that round; the status line names who is waiting and who is out. Still open: when the tournament ends, does the Christmas section and its status line disappear from later periods (recommended), or stay with the final result?

## Built: step 1, Scoreboard (2026-12-22)
- `lib/scoringPeriods.mjs` (tests: `tests/scoringPeriods.test.mjs`): groups windows by identical dates, Regular first; picks today's period; maps old links; lists teams with no pairing.
- `app/scoreboard/page.jsx` and `Scoreboard.module.css`: picker is one entry per period (`?period=<start date>`); one section per competition, each reading its own matchups and lineups; Christmas collapsed in an overlap period (opens on a click, or from an older Christmas link); phone shows the toggle on its own line.
- Checked on localhost with real data on desktop and a 390px phone: all 20 periods, old links, a bad period key.
- Differences from the mockup: section headings show for every period (as in the mockup); the Waiting/Out line is a plain "Not in a game this round: ..." because the bracket logic (slice B of `tasks/matchup-results.md`) is not built, so the page cannot yet say who is eliminated or waiting. Round 7 is shown even when not needed, and an unset Round 5-7 shows "No matchups for this round yet."
- No database change.

## Built: step 2, Matchup page (2026-12-22, branch `matchup-grouped-windows`)
- The two lists (competition, then week) are one period list, the same order and labels as the Scoreboard. It opens on today's period, Regular first.
- In an overlap period, tabs under the picker show both competitions with the opponent ("Week 1 · vs SL", "Crose Round 4 · vs SL"); the selected one drives the roster, lineup editor, locks and saves exactly as before. Links and forms that name `season_type` and `week` open that exact window.
- Not done: one "same lineup for both" save (step 3), and the heading still shows one competition at a time.

## Plan check (Codex adds gaps and risks below; no code changes)
(empty)

## Review findings (added after the build)
(empty)
