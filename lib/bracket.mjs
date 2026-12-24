/**
 * Jeff Crose Memorial Christmas Tournament (double elimination), as suggestions only.
 * Teams are fantasy team ids (1-8). Nothing here writes or rewrites a saved pairing.
 *
 * Inputs
 *   savedPairs: { [round]: [[teamA, teamB], ...] }          pairings saved for each Christmas window
 *   results:    [{ round, a, b, state, winner }]           state 'final' | 'waiting' | 'review'; winner is a team id
 * Output: one entry per bracket game, in play order:
 *   { id, round, teams: [a, b] | null, saved: bool, state, winner, loser, reason }
 * state: 'blank' (feeders not decided), 'suggested' (teams known, not saved), 'differs' (saved pairing is not the
 * bracket's), 'waiting', 'review', 'decided', 'not-needed' (round 7 only).
 */
export const FIRST_ROUND = [[1, 2], [3, 4], [5, 6], [7, 8]];

// Feeder refs: ["W"|"L", gameId]. Round 1 pairs are fixed by team number.
export const BRACKET = [
  { id: "R1-G1", round: 1, fixed: [1, 2] },
  { id: "R1-G2", round: 1, fixed: [3, 4] },
  { id: "R1-G3", round: 1, fixed: [5, 6] },
  { id: "R1-G4", round: 1, fixed: [7, 8] },
  { id: "W2-A", round: 2, feeders: [["W", "R1-G1"], ["W", "R1-G2"]] },
  { id: "W2-B", round: 2, feeders: [["W", "R1-G3"], ["W", "R1-G4"]] },
  { id: "L2-A", round: 2, feeders: [["L", "R1-G1"], ["L", "R1-G2"]] },
  { id: "L2-B", round: 2, feeders: [["L", "R1-G3"], ["L", "R1-G4"]] },
  { id: "W3", round: 3, feeders: [["W", "W2-A"], ["W", "W2-B"]] },
  { id: "L3-A", round: 3, feeders: [["W", "L2-A"], ["L", "W2-B"]] },
  { id: "L3-B", round: 3, feeders: [["W", "L2-B"], ["L", "W2-A"]] },
  { id: "L4", round: 4, feeders: [["W", "L3-A"], ["W", "L3-B"]] },
  { id: "L5", round: 5, feeders: [["L", "W3"], ["W", "L4"]] },
  { id: "F6", round: 6, feeders: [["W", "W3"], ["W", "L5"]] },
  { id: "F7", round: 7, feeders: [["W", "W3"], ["W", "L5"]], rematch: true }
];

const samePair = (p, a, b) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);

export function bracketGames({ savedPairs = {}, results = [] } = {}) {
  const out = new Map();
  const reasonFor = (game) => {
    if (game.state === "waiting") return `Waiting on ${game.teams.join(" vs ")}`;
    if (game.state === "review") return `Needs review: ${game.teams.join(" vs ")}`;
    return game.reason || `${game.id} is not decided`;
  };
  const side = (kind, ref) => {
    const feeder = out.get(ref);
    if (!feeder) return { reason: `Unknown game ${ref}` };
    if (feeder.state !== "decided") return { reason: reasonFor(feeder) };
    return { team: kind === "W" ? feeder.winner : feeder.loser };
  };

  for (const def of BRACKET) {
    const game = { id: def.id, round: def.round, teams: null, saved: false, state: "blank", winner: null, loser: null, reason: "" };
    out.set(def.id, game);
    let teams;
    if (def.fixed) teams = def.fixed;
    else {
      const sides = def.feeders.map(([kind, ref]) => side(kind, ref));
      const blocked = sides.find((s) => s.team == null);
      if (def.rematch) {
        const f6 = out.get("F6");
        if (f6.state !== "decided") { game.reason = `Round 6 is not decided`; out.set(def.id, game); continue; }
        // Round 7 happens only if the Round 5 winner (the one-loss team) beats the winners-bracket champion.
        const champion = side("W", "W3").team;
        if (f6.winner === champion) { game.state = "not-needed"; game.reason = "The winners-bracket champion won Round 6"; continue; }
      } else if (blocked) { game.reason = blocked.reason; continue; }
      teams = def.rematch ? out.get("F6").teams : sides.map((s) => s.team);
    }
    game.teams = teams;
    const saved = (savedPairs[def.round] || []).find((p) => samePair(p, teams[0], teams[1]));
    const involved = (savedPairs[def.round] || []).filter((p) => p.includes(teams[0]) || p.includes(teams[1]));
    game.saved = Boolean(saved);
    if (!saved) {
      if (involved.length) { game.state = "differs"; game.reason = `Round ${def.round} pairing differs from the bracket`; }
      else { game.state = "suggested"; game.reason = `Suggested: ${teams[0]} vs ${teams[1]}`; }
      continue;
    }
    const result = results.find((r) => r.round === def.round && samePair([r.a, r.b], teams[0], teams[1]));
    if (!result || result.state === "waiting") { game.state = "waiting"; continue; }
    if (result.state === "review" || (result.winner !== teams[0] && result.winner !== teams[1])) { game.state = "review"; continue; }
    game.state = "decided";
    game.winner = result.winner;
    game.loser = result.winner === teams[0] ? teams[1] : teams[0];
  }
  return BRACKET.map((d) => out.get(d.id));
}

/** Losses so far for each team, counting only decided tournament games. A team with two is out. */
export function tournamentLosses(games) {
  const losses = {};
  for (const g of games) if (g.state === "decided") losses[g.loser] = (losses[g.loser] || 0) + 1;
  return losses;
}

/** Next suggested games for a round: what the commissioner can save now. */
export function suggestionsForRound(games, round) {
  return games.filter((g) => g.round === round && g.teams && !g.saved && (g.state === "suggested" || g.state === "differs"));
}

/** Per team and part (starters, t1, t2): summed points and the recorder's state (review beats waiting beats final). */
export function partsByTeam(slotRows) {
  const teams = new Map();
  for (const row of slotRows) {
    const team = teams.get(row.fantasy_team_id) || {};
    const part = team[row.part] || { points: 0, state: 'final' };
    part.points += Number(row.points || 0);
    if (row.state === 'stale' || row.state === 'missing') part.state = 'review';
    else if (row.state === 'waiting' && part.state !== 'review') part.state = 'waiting';
    team[row.part] = part;
    teams.set(row.fantasy_team_id, team);
  }
  return teams;
}

