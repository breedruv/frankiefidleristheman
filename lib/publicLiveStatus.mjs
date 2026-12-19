// The live-stats status is public after the draft. Return only the fields the scoreboard uses.
export function publicLiveStatus(result) {
  const r = result ?? {};
  const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  return {
    checked_at: typeof r.checked_at === 'string' ? r.checked_at : null,
    source: typeof r.source === 'string' ? r.source.slice(0, 40) : null,
    live_games: number(r.live_games),
    live_rows: number(r.live_rows),
    finalized_games: number(r.finalized_games)
  };
}
