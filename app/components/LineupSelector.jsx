"use client";

import { useEffect, useMemo, useState } from "react";
import { positionWarnings } from "../../lib/lineupWarnings.mjs";

const getLabel = (player, teamAbbrById) => {
  const name = `${player.first_name ?? ""} ${player.last_name ?? ""}`.trim();
  const team =
    player.team_abbr ??
    teamAbbrById?.[player.team_id] ??
    player.team_name ??
    "--";
  return `${name} (${team})`;
};

const toOptions = (players, teamAbbrById) =>
  players.map((player) => ({
    value: String(player.player_id),
    label: getLabel(player, teamAbbrById)
  }));

const toValue = (value) => (value ? String(value) : "");

export default function LineupSelector({
  centers,
  forwards,
  guards,
  allPlayers,
  teamAbbrById,
  initialLineup,
  lockedPlayerIds = [],
  gameOptionsByPlayerId = {},
  lineupMode = "proposal",
  member = null,
  ownProposal = null,
  otherProposal = null,
  teamLineup = null
}) {
  const [centerId, setCenterId] = useState(toValue(initialLineup?.center_id));
  const [forward1Id, setForward1Id] = useState(toValue(initialLineup?.forward1_id));
  const [forward2Id, setForward2Id] = useState(toValue(initialLineup?.forward2_id));
  const [guard1Id, setGuard1Id] = useState(toValue(initialLineup?.guard1_id));
  const [guard2Id, setGuard2Id] = useState(toValue(initialLineup?.guard2_id));
  const [t1Id, setT1Id] = useState(toValue(initialLineup?.t1_id));
  const [t2Id, setT2Id] = useState(toValue(initialLineup?.t2_id));
  const [centerGameId, setCenterGameId] = useState(toValue(initialLineup?.center_game_id));
  const [forward1GameId, setForward1GameId] = useState(toValue(initialLineup?.forward1_game_id));
  const [forward2GameId, setForward2GameId] = useState(toValue(initialLineup?.forward2_game_id));
  const [guard1GameId, setGuard1GameId] = useState(toValue(initialLineup?.guard1_game_id));
  const [guard2GameId, setGuard2GameId] = useState(toValue(initialLineup?.guard2_game_id));
  const [t1GameId, setT1GameId] = useState(toValue(initialLineup?.t1_game_id));
  const [t2GameId, setT2GameId] = useState(toValue(initialLineup?.t2_game_id));
  const [addPlayerId, setAddPlayerId] = useState("");
  const [addMessage, setAddMessage] = useState("");

  const centerOptions = useMemo(() => toOptions(centers, teamAbbrById), [centers, teamAbbrById]);
  const forwardOptions = useMemo(() => toOptions(forwards, teamAbbrById), [forwards, teamAbbrById]);
  const guardOptions = useMemo(() => toOptions(guards, teamAbbrById), [guards, teamAbbrById]);
  const allOptions = useMemo(() => toOptions(allPlayers, teamAbbrById), [allPlayers, teamAbbrById]);
  const lockedSet = useMemo(
    () => new Set(lockedPlayerIds.map((value) => String(value))),
    [lockedPlayerIds]
  );

  const selectedIds = useMemo(
    () =>
      new Set([
        centerId,
        forward1Id,
        forward2Id,
        guard1Id,
        guard2Id,
        t1Id,
        t2Id
      ].filter(Boolean)),
    [centerId, forward1Id, forward2Id, guard1Id, guard2Id, t1Id, t2Id]
  );

  const filterOptions = (options, currentValue) =>
    options.filter(
      (option) =>
        option.value === currentValue ||
        !lockedSet.has(option.value)
    );

  const isSelectedLocked = (value) => value && lockedSet.has(value);
  const slots = [
    ["center_id", "C", centerId, setCenterId, centerGameId, setCenterGameId],
    ["forward1_id", "F1", forward1Id, setForward1Id, forward1GameId, setForward1GameId],
    ["forward2_id", "F2", forward2Id, setForward2Id, forward2GameId, setForward2GameId],
    ["guard1_id", "G1", guard1Id, setGuard1Id, guard1GameId, setGuard1GameId],
    ["guard2_id", "G2", guard2Id, setGuard2Id, guard2GameId, setGuard2GameId],
    ["t1_id", "T1", t1Id, setT1Id, t1GameId, setT1GameId],
    ["t2_id", "T2", t2Id, setT2Id, t2GameId, setT2GameId]
  ];
  const positionById = useMemo(
    () => new Map(allPlayers.map((player) => [String(player.player_id), player.player_position])),
    [allPlayers]
  );
  const warnings = positionWarnings(
    slots.map(([, label, value]) => ({ label, playerId: value })),
    positionById
  );
  const playerName = (id) => {
    const player = allPlayers.find((row) => String(row.player_id) === String(id));
    return player ? `${player.first_name ?? ""} ${player.last_name ?? ""}`.trim() : "That player";
  };
  const setSelection = (slotName, nextValue) => {
    const destination = slots.find(([name]) => name === slotName);
    if (!destination) return;
    const [, , currentValue, setValue, , setGame] = destination;
    if (!nextValue) {
      setValue("");
      setGame("");
      return;
    }
    const source = slots.find(([name, , value]) => name !== slotName && value === nextValue);
    if (source) {
      source[3](currentValue);
      source[5]("");
    }
    setValue(nextValue);
    setGame("");
  };
  const lineupSlot = (lineup, playerId) => {
    if (!lineup || !playerId) return "";
    return slots.find(([name]) => String(lineup[name] ?? "") === String(playerId))?.[1] || "";
  };
  const reference = (playerId) => {
    const labels = lineupMode === "team"
      ? [[member, ownProposal], [member === "Andrew" ? "Sam" : "Andrew", otherProposal]]
      : [[member === "Andrew" ? "Sam" : "Andrew", otherProposal], ["Team", teamLineup]];
    return labels.map(([owner, lineup]) => {
      const slot = lineupSlot(lineup, playerId);
      return slot ? (owner === "Team" ? slot : `${owner} ${slot}`) : "";
    }).filter(Boolean).join(" · ");
  };
  const addPlayer = () => {
    const player = allPlayers.find((row) => String(row.player_id) === addPlayerId);
    if (!player) return;
    if (selectedIds.has(addPlayerId)) {
      setAddMessage("That player is already in this lineup.");
      return;
    }
    const position = String(player.player_position || "").toUpperCase();
    const candidates = [
      ...(position.includes("C") ? ["center_id"] : []),
      ...(position.includes("F") ? ["forward1_id", "forward2_id"] : []),
      ...(position.includes("G") ? ["guard1_id", "guard2_id"] : [])
    ];
    const target = [...candidates, "t1_id", "t2_id"].find((name) => !slots.find(([slot]) => slot === name)?.[2]);
    if (!target) {
      setAddMessage("All eligible lineup slots are filled.");
      return;
    }
    setSelection(target, addPlayerId);
    setAddMessage(`${player.first_name ?? ""} ${player.last_name ?? ""} added to ${slots.find(([name]) => name === target)?.[1]}.`);
    setAddPlayerId("");
  };
  useEffect(() => {
    const selectPlayerGame = (event) => {
      const playerId = String(event.detail?.playerId ?? "");
      const gameId = String(event.detail?.gameId ?? "");
      const player = allPlayers.find((row) => String(row.player_id) === playerId);
      if (!player || !gameId) return;
      if (lockedSet.has(playerId)) {
        setAddMessage("Lineups are locked for this window.");
        return;
      }
      const currentSlot = slots.find(([, , value]) => value === playerId);
      if (currentSlot) {
        currentSlot[5](gameId);
        setAddMessage(`${player.first_name ?? ""} ${player.last_name ?? ""} updated to the selected game.`);
        return;
      }
      const position = String(player.player_position || "").toUpperCase();
      const candidates = [
        ...(position.includes("C") ? ["center_id"] : []),
        ...(position.includes("F") ? ["forward1_id", "forward2_id"] : []),
        ...(position.includes("G") ? ["guard1_id", "guard2_id"] : [])
      ];
      const targetName = [...candidates, "t1_id", "t2_id"].find((name) => !slots.find(([slot]) => slot === name)?.[2]);
      const target = slots.find(([name]) => name === targetName);
      if (!target) {
        setAddMessage("All eligible lineup slots are filled.");
        return;
      }
      target[3](playerId);
      target[5](gameId);
      setAddMessage(`${player.first_name ?? ""} ${player.last_name ?? ""} added to ${target[1]} for the selected game.`);
    };
    window.addEventListener("matchup-select-player-game", selectPlayerGame);
    return () => window.removeEventListener("matchup-select-player-game", selectPlayerGame);
  }, [centerId, forward1Id, forward2Id, guard1Id, guard2Id, t1Id, t2Id, allPlayers, lockedPlayerIds]);
  // Tell the roster table which players and games are selected so it can color them.
  useEffect(() => {
    const selection = slots.filter(([, , playerId]) => playerId).map(([, label, playerId, , gameId]) => ({ playerId, slot: label, gameId: gameId || "" }));
    window.__matchupSelection = selection;
    window.dispatchEvent(new CustomEvent("matchup-lineup-selection", { detail: selection }));
    return () => { window.__matchupSelection = []; window.dispatchEvent(new CustomEvent("matchup-lineup-selection", { detail: [] })); };
  }, [centerId, forward1Id, forward2Id, guard1Id, guard2Id, t1Id, t2Id, centerGameId, forward1GameId, forward2GameId, guard1GameId, guard2GameId, t1GameId, t2GameId]);
  const getGameOptions = (playerId) => {
    if (!playerId) return [];
    return gameOptionsByPlayerId?.[playerId] || [];
  };

  return (
    <div className="lineup-grid">
      {warnings.length ? (
        <div className="lineup-warning" role="alert">
          {warnings.map((warning) => (
            <p key={warning.slot}>
              {playerName(warning.playerId)} was drafted as a {warning.found} but is in the {warning.slot} slot. Starters must be drafted at the slot's position; the commissioner page will not accept this lineup.
            </p>
          ))}
        </div>
      ) : null}
      <div className="lineup-quick-add">
        <label htmlFor="lineup-quick-add-player">Add a player to the next available slot</label>
        <div>
          <select id="lineup-quick-add-player" value={addPlayerId} onChange={(event) => setAddPlayerId(event.target.value)}>
            <option value="">Choose a roster player</option>
            {allOptions.filter((option) => !selectedIds.has(option.value)).map((option) => (
              <option key={`add-${option.value}`} value={option.value}>{option.label}</option>
            ))}
          </select>
          <button className="ghost-pill" type="button" onClick={addPlayer} disabled={!addPlayerId}>Add player</button>
        </div>
        {addMessage ? <small role="status">{addMessage}</small> : null}
      </div>
      <label className="lineup-field">
        <span>Center {reference(centerId) ? <small className="lineup-reference">· {reference(centerId)}</small> : null}</span>
        <select
          name="center_id"
          value={centerId}
          onChange={(event) => setSelection("center_id", event.target.value)}
          disabled={isSelectedLocked(centerId)}
        >
          <option value="">Select center</option>
          {filterOptions(centerOptions, centerId).map((option) => (
            <option key={`c-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className={`lineup-game-select${centerGameId ? " is-chosen" : ""}`}
          name="center_game_id"
          value={centerGameId}
          onChange={(event) => setCenterGameId(event.target.value)}
          disabled={!centerId || isSelectedLocked(centerId)}
        >
          <option value="">Auto (first game)</option>
          {getGameOptions(centerId).map((option) => (
            <option key={`c-game-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="lineup-field">
        <span>Forward 1 {reference(forward1Id) ? <small className="lineup-reference">· {reference(forward1Id)}</small> : null}</span>
        <select
          name="forward1_id"
          value={forward1Id}
          onChange={(event) => setSelection("forward1_id", event.target.value)}
          disabled={isSelectedLocked(forward1Id)}
        >
          <option value="">Select forward</option>
          {filterOptions(forwardOptions, forward1Id).map((option) => (
            <option key={`f1-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className={`lineup-game-select${forward1GameId ? " is-chosen" : ""}`}
          name="forward1_game_id"
          value={forward1GameId}
          onChange={(event) => setForward1GameId(event.target.value)}
          disabled={!forward1Id || isSelectedLocked(forward1Id)}
        >
          <option value="">Auto (first game)</option>
          {getGameOptions(forward1Id).map((option) => (
            <option key={`f1-game-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="lineup-field">
        <span>Forward 2 {reference(forward2Id) ? <small className="lineup-reference">· {reference(forward2Id)}</small> : null}</span>
        <select
          name="forward2_id"
          value={forward2Id}
          onChange={(event) => setSelection("forward2_id", event.target.value)}
          disabled={isSelectedLocked(forward2Id)}
        >
          <option value="">Select forward</option>
          {filterOptions(forwardOptions, forward2Id).map((option) => (
            <option key={`f2-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className={`lineup-game-select${forward2GameId ? " is-chosen" : ""}`}
          name="forward2_game_id"
          value={forward2GameId}
          onChange={(event) => setForward2GameId(event.target.value)}
          disabled={!forward2Id || isSelectedLocked(forward2Id)}
        >
          <option value="">Auto (first game)</option>
          {getGameOptions(forward2Id).map((option) => (
            <option key={`f2-game-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="lineup-field">
        <span>Guard 1 {reference(guard1Id) ? <small className="lineup-reference">· {reference(guard1Id)}</small> : null}</span>
        <select
          name="guard1_id"
          value={guard1Id}
          onChange={(event) => setSelection("guard1_id", event.target.value)}
          disabled={isSelectedLocked(guard1Id)}
        >
          <option value="">Select guard</option>
          {filterOptions(guardOptions, guard1Id).map((option) => (
            <option key={`g1-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className={`lineup-game-select${guard1GameId ? " is-chosen" : ""}`}
          name="guard1_game_id"
          value={guard1GameId}
          onChange={(event) => setGuard1GameId(event.target.value)}
          disabled={!guard1Id || isSelectedLocked(guard1Id)}
        >
          <option value="">Auto (first game)</option>
          {getGameOptions(guard1Id).map((option) => (
            <option key={`g1-game-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="lineup-field">
        <span>Guard 2 {reference(guard2Id) ? <small className="lineup-reference">· {reference(guard2Id)}</small> : null}</span>
        <select
          name="guard2_id"
          value={guard2Id}
          onChange={(event) => setSelection("guard2_id", event.target.value)}
          disabled={isSelectedLocked(guard2Id)}
        >
          <option value="">Select guard</option>
          {filterOptions(guardOptions, guard2Id).map((option) => (
            <option key={`g2-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className={`lineup-game-select${guard2GameId ? " is-chosen" : ""}`}
          name="guard2_game_id"
          value={guard2GameId}
          onChange={(event) => setGuard2GameId(event.target.value)}
          disabled={!guard2Id || isSelectedLocked(guard2Id)}
        >
          <option value="">Auto (first game)</option>
          {getGameOptions(guard2Id).map((option) => (
            <option key={`g2-game-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="lineup-field">
        <span>T1 {reference(t1Id) ? <small className="lineup-reference">· {reference(t1Id)}</small> : null}</span>
        <select
          name="t1_id"
          value={t1Id}
          onChange={(event) => setSelection("t1_id", event.target.value)}
          disabled={isSelectedLocked(t1Id)}
        >
          <option value="">Select tiebreaker</option>
          {filterOptions(allOptions, t1Id).map((option) => (
            <option key={`t1-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className={`lineup-game-select${t1GameId ? " is-chosen" : ""}`}
          name="t1_game_id"
          value={t1GameId}
          onChange={(event) => setT1GameId(event.target.value)}
          disabled={!t1Id || isSelectedLocked(t1Id)}
        >
          <option value="">Auto (first game)</option>
          {getGameOptions(t1Id).map((option) => (
            <option key={`t1-game-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="lineup-field">
        <span>T2 {reference(t2Id) ? <small className="lineup-reference">· {reference(t2Id)}</small> : null}</span>
        <select
          name="t2_id"
          value={t2Id}
          onChange={(event) => setSelection("t2_id", event.target.value)}
          disabled={isSelectedLocked(t2Id)}
        >
          <option value="">Select tiebreaker</option>
          {filterOptions(allOptions, t2Id).map((option) => (
            <option key={`t2-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className={`lineup-game-select${t2GameId ? " is-chosen" : ""}`}
          name="t2_game_id"
          value={t2GameId}
          onChange={(event) => setT2GameId(event.target.value)}
          disabled={!t2Id || isSelectedLocked(t2Id)}
        >
          <option value="">Auto (first game)</option>
          {getGameOptions(t2Id).map((option) => (
            <option key={`t2-game-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {/* Disabled (locked) selects are not submitted, so locked slots keep their values through hidden fields. */}
      {[["center", centerId, centerGameId], ["forward1", forward1Id, forward1GameId], ["forward2", forward2Id, forward2GameId],
        ["guard1", guard1Id, guard1GameId], ["guard2", guard2Id, guard2GameId], ["t1", t1Id, t1GameId], ["t2", t2Id, t2GameId]]
        .filter(([, id]) => isSelectedLocked(id))
        .map(([slot, id, gameId]) => <span key={`locked-${slot}`} hidden><input type="hidden" name={`${slot}_id`} value={id} /><input type="hidden" name={`${slot}_game_id`} value={gameId || ""} /></span>)}
    </div>
  );
}
