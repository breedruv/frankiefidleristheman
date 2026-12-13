"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { rankPlayers } from "../../lib/tradeTracker.mjs";
import styles from "./TradeTracker.module.css";

const POSITIONS = [["", "All"], ["C", "Centers"], ["F", "Forwards"], ["G", "Guards"]];
const one = (value) => value == null ? "—" : value.toFixed(1);
const plain = (value) => value ?? "—";
const signed = (value) => value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(1)}`;

// heat: "high" shades bigger numbers greener, "low" shades smaller ones greener.
const COLUMNS = [
  { key: "standing", label: "#", title: "Standing by average rank", show: plain },
  { key: "name", label: "Player", text: true },
  { key: "position", label: "Pos", text: true },
  { key: "college", label: "College", text: true },
  { key: "team", label: "Team", title: "Fantasy team", text: true },
  { key: "pickNumber", label: "Pick", title: "Overall draft pick", show: plain },
  { key: "game0", label: "Last", title: "Most recent game", show: plain },
  { key: "game1", label: "L-1", title: "One game before that", show: plain },
  { key: "game2", label: "L-2", title: "Two games before that", show: plain },
  { key: "last3", label: "Avg L3", title: "Average of the last three games", show: one, heat: "high" },
  { key: "ppg", label: "PPG", title: "Season points per game", show: one, heat: "high" },
  { key: "max", label: "Max", show: plain },
  { key: "min", label: "Min", title: "Fewest points in a game", show: plain },
  { key: "adj", label: "Adj PPG", title: "PPG without the best and worst game", show: one, heat: "high" },
  { key: "rankLast3", label: "Rk L3", title: "Rank by last three", show: plain, low: true },
  { key: "rankPpg", label: "Rk PPG", title: "Rank by season PPG", show: plain, low: true },
  { key: "rankAdj", label: "Rk Adj", title: "Rank by adjusted PPG", show: plain, low: true },
  { key: "avgRank", label: "Avg Rk", title: "Average of the three ranks, lower is better", show: one, heat: "low", low: true },
  { key: "value", label: "vs Pick", title: "Draft order minus average rank; positive is beating the draft slot", show: signed },
  { key: "games", label: "G", title: "Games counted", show: plain },
  { key: "zeroGames", label: "0 Min", title: "Games with no minutes played", show: plain }
];

export default function Rankings({ players }) {
  const [position, setPosition] = useState("");
  const [team, setTeam] = useState("");
  const [countZeros, setCountZeros] = useState(true);
  const [sort, setSort] = useState({ key: "standing", ascending: true });

  const teams = useMemo(() => [...new Set(players.map((player) => player.team).filter(Boolean))].sort(), [players]);

  // Ranks are within the position shown. The team filter only hides rows, so it never changes a rank.
  const ranked = useMemo(() => {
    const group = position ? players.filter((player) => player.position === position) : players;
    const rows = rankPlayers(group, countZeros);
    const before = countZeros ? null : new Map(rankPlayers(group, true).map((row) => [row.player_id, row.standing]));
    return rows.map((row) => ({
      ...row,
      game0: row.recent[0], game1: row.recent[1], game2: row.recent[2],
      moved: before && row.standing != null && before.get(row.player_id) != null ? before.get(row.player_id) - row.standing : 0
    }));
  }, [players, position, countZeros]);

  const ranges = useMemo(() => Object.fromEntries(COLUMNS.filter((column) => column.heat).map((column) => {
    const values = ranked.map((row) => row[column.key]).filter((value) => value != null);
    return [column.key, [Math.min(...values), Math.max(...values)]];
  })), [ranked]);

  const rows = useMemo(() => {
    const column = COLUMNS.find((item) => item.key === sort.key);
    const direction = sort.ascending ? 1 : -1;
    return ranked
      .filter((row) => !team || row.team === team)
      .sort((a, b) => {
        const x = a[column.key];
        const y = b[column.key];
        if (x == null || y == null) return (x == null) - (y == null); // blanks stay at the bottom
        return direction * (column.text ? x.localeCompare(y) : x - y);
      });
  }, [ranked, team, sort]);

  const toggleSort = (column) => setSort((current) => current.key === column.key
    ? { key: column.key, ascending: !current.ascending }
    : { key: column.key, ascending: Boolean(column.text || column.low || column.key === "standing" || column.key === "pickNumber") });

  const shade = (column, value) => {
    if (!column.heat || value == null) return undefined;
    const [low, high] = ranges[column.key];
    const share = high === low ? 0 : (value - low) / (high - low);
    const strength = Math.round((column.heat === "high" ? share : 1 - share) * 100);
    return { backgroundColor: `color-mix(in srgb, #24805a ${strength}%, transparent)` };
  };

  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.tabs} role="group" aria-label="Position">
          {POSITIONS.map(([value, label]) => (
            <button key={label} type="button" aria-pressed={position === value} onClick={() => setPosition(value)}>{label}</button>
          ))}
        </div>
        <label className={styles.filter}>
          Fantasy team
          <select value={team} onChange={(event) => setTeam(event.target.value)}>
            <option value="">All teams</option>
            {teams.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
        <label className="ppg-toggle">
          <input type="checkbox" role="switch" checked={countZeros} onChange={(event) => setCountZeros(event.target.checked)} />
          Count 0-minute games
        </label>
      </div>
      <p className={styles.note} role="status">
        {rows.length} players. Ranks compare {position ? `the drafted ${POSITIONS.find(([value]) => value === position)[1].toLowerCase()}` : "all drafted players"}.
        {countZeros ? " 0-minute games count as zero points." : " 0-minute games are left out; arrows show places moved compared with counting them."}
        {" "}Finished games only.
      </p>
      <div className={styles.scroller} role="region" aria-label="Player rankings" tabIndex={0}>
        <table className={styles.table}>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column.key} scope="col" aria-sort={sort.key === column.key ? (sort.ascending ? "ascending" : "descending") : undefined}>
                  <button type="button" title={column.title} onClick={() => toggleSort(column)}>{column.label}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.player_id} className={row.isUs ? styles.us : undefined}>
                {COLUMNS.map((column) => column.key === "name" ? (
                  <th key={column.key} scope="row"><Link href={`/players/${row.player_id}`}>{row.name}</Link></th>
                ) : (
                  <td key={column.key} style={shade(column, row[column.key])}>
                    {column.text ? row[column.key] || "—" : column.show(row[column.key])}
                    {column.key === "standing" && row.moved ? (
                      <span className={row.moved > 0 ? styles.up : styles.down}>
                        <span aria-hidden="true">{row.moved > 0 ? "▲" : "▼"}</span>
                        <span className="sr-only">{row.moved > 0 ? "up" : "down"} </span>
                        {Math.abs(row.moved)}
                      </span>
                    ) : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
