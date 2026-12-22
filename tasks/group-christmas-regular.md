# Plan: group the Christmas Tournament and Regular Season windows (Matchup and Scoreboard)

Status: PLAN, awaiting Andrew's approval. No code written. Builder: Claude. Reviewer: Codex. Full process (new layout on two pages; step 3 touches lineups).
Builds on `tasks/matchup-submit-and-overlap.md` (Part 2 already covers the lineup side of the overlap on `/matchup` and `/commissioner`). This plan adds the grouped view, and adds the Scoreboard, which that plan does not cover.

## Asked by Andrew (2026-12-21)
Group the Christmas Tournament weeks and the Regular Season weeks together on the Matchup pages, and on the Scoreboard too.

## Confirmed by Andrew (2026-12-21)
- Dates with no regular-season games (Rounds 1-3, Nov. 30-Dec. 20) show the Christmas games.
- Once the regular season starts and the competitions overlap, the **Regular Season shows first** and the Christmas Tournament second, because more people follow the regular season. This applies to the Scoreboard and the Matchup page, and replaces the earlier rule that put Christmas first while A/S was alive (`docs/season.md`).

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
- **Scoreboard:** one page per period. For an overlapping period, two sections, Regular first, each with its own heading and its own matchup cards: "Regular Season · Week 1" and "Jeff Crose Memorial · Round 4". A period with Christmas only (Rounds 1-3) shows just the Christmas section. Each section reads its own lineups, so a team that entered different lineups for the two competitions shows each correctly. A team knocked out of the tournament appears only in the Regular section. Live count, "Today" highlight and the live dot count each game once across both sections.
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
1. ~~Scoreboard order~~ Settled (2026-12-21): Regular first, Christmas second, both stacked. Still open: on a phone, stacked means a long scroll in an overlap week. Keep the Christmas section open, or collapsed under a tap?
2. **Matchup page:** keep the Christmas/Regular toggle and show both opponents in the header (recommended), or show both lineup editors one under the other.
3. **After the tournament:** when Christmas ends for a team, hide its Christmas section for that team only (recommended) or show an "Eliminated" card.

## Plan check (Codex adds gaps and risks below; no code changes)
(empty)

## Review findings (added after the build)
(empty)
