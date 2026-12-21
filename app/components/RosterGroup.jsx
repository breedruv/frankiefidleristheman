"use client";

import { Fragment, useEffect, useState } from "react";

function PlayerGameHistory({ player, opponentOptions = [] }) {
  const [open, setOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(5);
  const [games, setGames] = useState(null);
  const [error, setError] = useState("");
  const [opponentId, setOpponentId] = useState("");
  const [lastMeeting, setLastMeeting] = useState(null);
  const [meetingError, setMeetingError] = useState("");
  const [meetingLoading, setMeetingLoading] = useState(false);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || games) return;
    try {
      const response = await fetch(`/api/player-detail?playerId=${player.player_id}&limit=250`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load game log.");
      setGames(data.games || []);
    } catch (err) {
      setError(err.message || "Unable to load game log.");
    }
  }

  async function loadLastMeeting() {
    if (!opponentId) return;
    setMeetingLoading(true);
    setMeetingError("");
    try {
      const response = await fetch(`/api/player-detail?playerId=${player.player_id}&opponentId=${opponentId}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load the previous matchup.");
      setLastMeeting(data.games?.[0] || false);
    } catch (err) {
      setMeetingError(err.message || "Unable to load the previous matchup.");
    } finally {
      setMeetingLoading(false);
    }
  }

  const visibleGames = visibleCount === "all" ? games || [] : (games || []).slice(0, visibleCount);

  return (
    <div className="roster-game-history">
      <button className="ghost-pill" type="button" aria-expanded={open} onClick={toggle}>
        {open ? "Hide games" : "Last 5 games"}
      </button>
      {open ? (
        <div className="roster-game-history-content">
          {error ? <p role="alert">{error}</p> : games === null ? <p role="status">Loading games…</p> : games.length === 0 ? <p>No games played in 2026–27 yet.</p> : (
            <>
              <div className="roster-game-history-table-wrap">
              <table className="table roster-game-history-table">
                <thead><tr><th>Date</th><th>Opponent</th><th>H/A</th><th>PTS</th><th>MIN</th><th>REB</th><th>AST</th><th></th></tr></thead>
                <tbody>
                {visibleGames.map((game) => (
                  <tr key={game.game_id}>
                    <td>{game.game_date || "--"}</td>
                    <td>{game.opponent_name || "Opponent"}</td>
                    <td>{game.home_away || "--"}</td>
                    <td>{game.pts ?? "--"}</td>
                    <td>{game.minutes ?? "--"}</td>
                    <td>{game.reb ?? "--"}</td>
                    <td>{game.ast ?? "--"}</td>
                    <td><a href={`https://www.espn.com/mens-college-basketball/game/_/gameId/${game.game_id}`} target="_blank" rel="noopener noreferrer">ESPN</a></td>
                  </tr>
                ))}
                </tbody>
              </table>
              </div>
              {games.length > 1 ? <div className="roster-game-history-controls"><button className={visibleCount === 10 ? "solid-pill" : "ghost-pill"} type="button" onClick={() => setVisibleCount(10)}>Show 10</button><button className={visibleCount === "all" ? "solid-pill" : "ghost-pill"} type="button" onClick={() => setVisibleCount("all")}>Show All</button></div> : null}
              {opponentOptions.length ? (
                <div className="roster-last-meeting">
                  <label>
                    Last meeting vs
                    <select value={opponentId} onChange={(event) => { setOpponentId(event.target.value); setLastMeeting(null); }}>
                      <option value="">Choose opponent</option>
                      {opponentOptions.map((opponent) => <option key={opponent.id} value={opponent.id}>{opponent.label}</option>)}
                    </select>
                  </label>
                  <button className="ghost-pill" type="button" onClick={loadLastMeeting} disabled={!opponentId || meetingLoading}>{meetingLoading ? "Loading…" : "Show last meeting"}</button>
                  {meetingError ? <small role="alert">{meetingError}</small> : null}
                  {lastMeeting !== null ? (
                    <p>{lastMeeting === false ? "No previous game found against that school." : `${lastMeeting.game_date || "Date unavailable"}: ${lastMeeting.pts ?? "--"} PTS, ${lastMeeting.reb ?? "--"} REB, ${lastMeeting.ast ?? "--"} AST, ${lastMeeting.minutes ?? "--"} MIN`}</p>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

const formatNumber = (value, digits = 1) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "--";
  }
  return Number(value).toFixed(digits);
};

export default function RosterGroup({ title, rows, teamAbbrById, opponentOptionsByPlayerId = {}, gamesByPlayerId = {} }) {
  const [ppgMode, setPpgMode] = useState("season");
  // Lineup editor selections: player id -> { slot, gameId } (empty gameId means Auto, the first game).
  const [picked, setPicked] = useState({});
  useEffect(() => {
    const apply = (list) => setPicked(Object.fromEntries((list || []).map((item) => [String(item.playerId), { slot: item.slot, gameId: String(item.gameId || "") }])));
    apply(window.__matchupSelection);
    const onChange = (event) => apply(event.detail);
    window.addEventListener("matchup-lineup-selection", onChange);
    return () => window.removeEventListener("matchup-lineup-selection", onChange);
  }, []);
  const ppgLabel = ppgMode === "last5" ? "PPG (Last 5)" : "PPG (Season)";
  const ppgValue = (player) => (ppgMode === "last5" ? player.last5_ppg : player.ppg);
  const medianValue = (player) =>
    ppgMode === "last5" ? player.last5_median_ppg : player.median_ppg;
  const maxGames = Math.max(1, ...rows.map((player) => (gamesByPlayerId[player.player_id] || []).length));
  const detailColumnCount = 8 + maxGames;

  return (
    <div style={{ marginBottom: "1.5rem" }}>
      <div className="section-title" style={{ marginBottom: "0.5rem" }}>
        <div className="title-with-toggle">
          <h2>{title}</h2>
          <label className="ppg-toggle">
            <span>Season</span>
            <input
              type="checkbox"
              checked={ppgMode === "last5"}
              onChange={(event) => setPpgMode(event.target.checked ? "last5" : "season")}
              aria-label={`Toggle ${title} PPG mode`}
            />
            <span>Last 5</span>
          </label>
        </div>
        <span className="section-subtitle">Fantasy roster stats</span>
      </div>
      <div className="roster-group-table-wrap">
      <table className="table matchup-roster-table">
        <thead>
          <tr>
            <th>Player</th>
            <th>Team</th>
            <th>{ppgLabel}</th>
            <th>Median</th>
            <th>MPG</th>
            <th>FGM/FGA</th>
            <th>3PM/3PA</th>
            <th className="roster-games-separator" aria-hidden="true"></th>
            {Array.from({ length: maxGames }, (_, index) => <th key={`game-heading-${index}`}>Game {index + 1}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={detailColumnCount}>No players in this group.</td>
            </tr>
          ) : (
            rows.map((player) => (
              <Fragment key={player.player_id}>
              <tr className={picked[String(player.player_id)] ? "is-picked" : undefined}>
                <td>
                  <span className="matchup-roster-player">
                    {player.headshot ? <img src={player.headshot} alt="" loading="lazy" /> : <span className="matchup-roster-avatar" aria-hidden="true">{`${player.first_name?.[0] ?? ""}${player.last_name?.[0] ?? ""}`}</span>}
                    <strong>{`${player.first_name ?? ""} ${player.last_name ?? ""}`.trim()}</strong>
                    {picked[String(player.player_id)] ? <small className="picked-slot">{picked[String(player.player_id)].slot}</small> : null}
                  </span>
                </td>
                <td>{player.team_abbr ?? teamAbbrById?.[player.team_id] ?? player.team_name ?? "--"}</td>
                <td>{formatNumber(ppgValue(player))}</td>
                <td>{formatNumber(medianValue(player))}</td>
                <td>{formatNumber(player.mpg)}</td>
                <td>{`${formatNumber(player.fgm)} / ${formatNumber(player.fga)}`}</td>
                <td>{`${formatNumber(player.tpm)} / ${formatNumber(player.tpa)}`}</td>
                <td className="roster-games-separator" aria-hidden="true"></td>
                {Array.from({ length: maxGames }, (_, index) => {
                  const game = (gamesByPlayerId[player.player_id] || [])[index];
                  const pick = picked[String(player.player_id)];
                  const chosen = Boolean(game && pick && (pick.gameId ? pick.gameId === String(game.game_id) : index === 0));
                  return <td key={`${player.player_id}-window-game-${index}`} className={`matchup-window-game-cell${chosen ? " is-chosen" : ""}`}>{game ? <div className="matchup-window-game-content"><a className="matchup-window-game" href={`https://www.espn.com/mens-college-basketball/game/_/gameId/${game.game_id}`} target="_blank" rel="noopener noreferrer"><strong>{game.date_label}</strong><span>{game.home_away === "Away" ? `@${game.opponent}` : `vs ${game.opponent}`}</span>{game.opponent_defense_rank != null || game.opponent_defense_rating != null ? <small>{`Opponent KP D${game.opponent_defense_rank == null ? "" : ` #${game.opponent_defense_rank}`}${game.opponent_defense_rating == null ? "" : ` · ${Number(game.opponent_defense_rating).toFixed(1)}`}`}</small> : null}<small>{game.status || game.home_away || "ESPN game"}</small>{game.projection_label ? <small className="matchup-projection" title={game.projection_title || undefined}>{game.projection_label}</small> : null}</a><button className="matchup-select-game" type="button" onClick={() => window.dispatchEvent(new CustomEvent("matchup-select-player-game", { detail: { playerId: player.player_id, gameId: game.game_id } }))}>{chosen ? (pick.gameId ? "Selected" : "Auto") : "Select"}</button></div> : <span className="empty-window-game">—</span>}</td>;
                })}
              </tr>
              <tr><td colSpan={detailColumnCount}><PlayerGameHistory player={player} opponentOptions={opponentOptionsByPlayerId[player.player_id] || []} /></td></tr>
              </Fragment>
            ))
          )}
        </tbody>
      </table>
      </div>
    </div>
  );
}
