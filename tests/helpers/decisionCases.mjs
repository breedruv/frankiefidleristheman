const side = (team, s, t1 = [0, 'final'], t2 = [0, 'final'], starterState = 'final') => ({
  team, starters: { points: s, state: starterState }, t1: { points: t1[0], state: t1[1] }, t2: { points: t2[0], state: t2[1] }
});
// Shared by tests/matchupResults.test.mjs (JS) and tests/matchup-results-storage.test.mjs (SQL) for parity.
export const DECISION_CASES = [
  [side(1, 77), side(2, 67), { status: 'decided', decided_by: 'starters', winner: 1 }],
  [side(3, 72), side(4, 93), { status: 'decided', decided_by: 'starters', winner: 4 }],
  [side(1, 80, [8, 'final']), side(2, 80, [9, 'final']), { status: 'decided', decided_by: 't1', winner: 2 }],
  [side(1, 80, [9, 'final'], [3, 'final']), side(2, 80, [9, 'final'], [1, 'final']), { status: 'decided', decided_by: 't2', winner: 1 }],
  [side(1, 80, [9, 'final'], [3, 'final']), side(2, 80, [9, 'final'], [3, 'final']), { status: 'review', review_reason: 'Tied through T2' }],
  // Early decision: the side that is finished cannot gain points, so a leader with players still to play has clinched.
  [side(1, 70, [0, 'waiting'], [0, 'waiting'], 'waiting'), side(2, 50), { status: 'decided', decided_by: 'starters', winner: 1 }],
  [side(1, 50, [0, 'waiting'], [0, 'waiting'], 'waiting'), side(2, 70), { status: 'waiting', waiting_for: 'starters' }],
  [side(1, 70, [0, 'waiting'], [0, 'waiting'], 'waiting'), side(2, 70), { status: 'waiting', waiting_for: 'starters' }],
  [side(1, 60, [0, 'waiting'], [0, 'waiting'], 'waiting'), side(2, 90, [0, 'final'], [0, 'final'], 'waiting'), { status: 'waiting', waiting_for: 'starters' }],
  [side(1, 90, [0, 'waiting'], [0, 'waiting'], 'waiting'), side(2, 60, [0, 'final'], [0, 'final'], 'review'), { status: 'review', review_reason: 'Missing or stale starters data' }],
  [side(1, 80, [4, 'waiting']), side(2, 80), { status: 'waiting', waiting_for: 't1' }],
  // T1 still running does not matter once the starters differ.
  [side(1, 81, [4, 'waiting']), side(2, 80), { status: 'decided', decided_by: 'starters', winner: 1 }],
  [side(1, 80, [0, 'final'], [0, 'final'], 'review'), side(2, 50), { status: 'review', review_reason: 'Missing or stale starters data' }],
  // A review on T1 matters only when T1 is needed.
  [side(1, 81, [0, 'review']), side(2, 80), { status: 'decided', decided_by: 'starters', winner: 1 }],
  [side(1, 80, [0, 'review']), side(2, 80), { status: 'review', review_reason: 'Missing or stale t1 data' }]
];

