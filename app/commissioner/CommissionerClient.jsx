"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getRosterSheet, leaveCommissioner, lockWindow, saveMatchups, saveTeamLineup } from "./actions";
import { addSuggestedPairs, toSlots, validatePairings } from "../../lib/matchupRules.mjs";
import { SLOTS } from "../../lib/lineupRules.mjs";
import { buildGrid, toHtml, toTsv } from "../../lib/lineupGrid.mjs";
import { buildXlsx, ROSTER_LAYOUT } from "../../lib/lineupXlsx.mjs";
import { buildRosterGrid } from "../../lib/rosterGrid.mjs";
import styles from "./commissioner.module.css";

const norm = (text) => text.toLowerCase().replace(/[^a-z0-9 ]/g, "");
const MAX_SHOWN = 40; // far above a roster (18 plus trades); the list scrolls

const toEntries = (team) => team.slots.map((s) => ({ slot: s.slot, playerId: s.playerId, gm: s.gm ?? "", confirmStale: false }));

function PlayerBox({ roster, taken, letter, value, onChange, inputRef, onAdvance }) {
  const [text, setText] = useState(value ? roster.find((p) => p.playerId === value)?.name ?? "" : "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // One list drives both what is drawn and what the keys select.
  const shown = useMemo(() => {
    const wanted = norm(text);
    return roster.filter((p) => !taken.has(p.playerId) && (!letter || p.letters.includes(letter)) && (!wanted || norm(`${p.name} ${p.college}`).includes(wanted)))
      .sort((a, b) => Number(norm(b.name).startsWith(wanted)) - Number(norm(a.name).startsWith(wanted)))
      .slice(0, MAX_SHOWN);
  }, [roster, taken, letter, text]);
  const highlighted = shown.length ? Math.min(Math.max(active, 0), shown.length - 1) : -1;
  const choose = (player, advance) => {
    setText(player.name);
    setOpen(false);
    onChange(player.playerId);
    if (advance) onAdvance?.();
  };
  const keyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) { setOpen(true); setActive(0); } else setActive(Math.min(highlighted + 1, shown.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(Math.max(highlighted - 1, 0));
    } else if (event.key === "Escape") setOpen(false);
    else if ((event.key === "Enter" || event.key === "Tab") && text && !value && shown.length) {
      if (event.key === "Enter") event.preventDefault();
      choose(shown[highlighted], event.key === "Enter");
    } else if (event.key === "Enter") event.preventDefault();
  };
  return (
    <div className={styles.box}>
      <input ref={inputRef} value={text} placeholder="Type a name" autoComplete="off" role="combobox" aria-expanded={open}
        className={value ? styles.picked : ""}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); if (value) onChange(null); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onKeyDown={keyDown} />
      {open && !value && !shown.length && text ? <p className={styles.none}>No {letter ? `${letter}-eligible ` : ""}player matches</p> : null}
      {open && !value && shown.length ? (
        <ul className={styles.list} role="listbox">
          {shown.map((p, i) => (
            <li key={p.playerId} role="option" aria-selected={i === highlighted} className={i === highlighted ? styles.active : ""}
              ref={(el) => { if (el && i === highlighted) el.scrollIntoView({ block: "nearest" }); }}
              onMouseDown={(e) => { e.preventDefault(); choose(p, true); }}>
              {p.name} <span>{p.college}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TeamCard({ team, window, locked, onSaved, onLocked }) {
  const [entries, setEntries] = useState(() => toEntries(team));
  const [version, setVersion] = useState(team.version);
  const [dirty, setDirty] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const [syncId, setSyncId] = useState(0); // bumps when the form is replaced from server data, so the name boxes redraw
  const [message, setMessage] = useState(null);
  const [pending, start] = useTransition();
  const refs = useRef([]);
  const byId = new Map(team.roster.map((p) => [p.playerId, p]));

  // When the server sends a newer saved version, it replaces the form unless there are unsaved
  // edits (those are never erased). Our own save updates `version` first, so it never reverts.
  useEffect(() => {
    if (team.version === version) { setOutdated(false); return; }
    if (dirty) { setOutdated(true); return; }
    setEntries(toEntries(team));
    setVersion(team.version);
    setSyncId((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team.version]);

  const set = (index, patch) => { setDirty(true); setEntries((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row))); };
  const staleSlots = team.slots.filter((s, i) => s.staleGame && !entries[i].confirmStale);
  const save = () => start(async () => {
    const result = await saveTeamLineup({ seasonType: window.season_type, week: window.week, teamId: team.teamId, version, entries });
    if (result.ok) {
      setVersion(result.version);
      setDirty(false);
      setOutdated(false);
      setMessage({ ok: true, text: "Saved" });
      onSaved();
    } else {
      setMessage({ ok: false, text: result.error });
      if (result.locked) onLocked();
    }
  });

  return (
    <section className={styles.card} aria-label={`${team.code} lineup`}>
      <h3>{team.teamId} {team.code} <small>{team.saved ? "saved" : "not entered"}{dirty ? " - unsaved changes" : ""}</small></h3>
      {outdated ? <p className={styles.error} role="alert">This lineup was changed elsewhere. Reload the page to see it; your edits are kept until then.</p> : null}
      {SLOTS.map((def, i) => {
        const slot = team.slots[i];
        const entry = entries[i];
        const shownPlayer = locked ? byId.get(slot.playerId) : byId.get(entry.playerId);
        const taken = new Set(entries.filter((_, j) => j !== i).map((e) => e.playerId).filter(Boolean));
        const mismatch = shownPlayer && def.letter && !shownPlayer.letters.includes(def.letter);
        const stale = slot.staleGame && !entry.confirmStale;
        return (
          <div className={styles.row} key={def.slot}>
            <span className={styles.slot}>{def.label}</span>
            <input className={styles.gm} aria-label={`${def.slot} game number`} placeholder="gm" inputMode="numeric"
              value={locked ? (slot.gm ?? "") : entry.gm} disabled={locked}
              onChange={(e) => set(i, { gm: e.target.value, confirmStale: true })} />
            {locked ? <span className={styles.fixed}>{shownPlayer?.name ?? "-"}</span> : (
              <PlayerBox key={`${def.slot}-${syncId}`} roster={team.roster} taken={taken} letter={def.letter} value={entry.playerId}
                inputRef={(el) => { refs.current[i] = el; }} onChange={(id) => set(i, { playerId: id })}
                onAdvance={() => refs.current[i + 1]?.focus()} />
            )}
            <span className={styles.college}>{shownPlayer?.college ?? ""}</span>
            {mismatch ? <span className={styles.warn} title={shownPlayer.letters.length ? `Drafted at ${shownPlayer.letters[0]}, not ${def.letter}` : "No drafted position on file"}>!</span> : null}
            {stale ? (
              <span className={styles.stale}>
                Saved game left the schedule{" "}
                {locked ? null : <button type="button" onClick={() => set(i, { gm: "", confirmStale: true })}>Use first game</button>}
              </span>
            ) : null}
          </div>
        );
      })}
      {locked ? null : <button type="button" className={styles.save} onClick={save} disabled={pending || staleSlots.length > 0}>{pending ? "Saving..." : "Save lineup"}</button>}
      {staleSlots.length && !locked ? <p className={styles.error}>Pick a game number, or "Use first game", for the flagged slot before saving.</p> : null}
      {message ? <p className={message.ok ? styles.ok : styles.error} role="status">{message.text}</p> : null}
    </section>
  );
}

const STATE_TEXT = { decided: "Decided", waiting: "Waiting for scores", review: "Needs review", suggested: "Suggested", differs: "Saved pairing differs", blank: "Not set yet", "not-needed": "Not needed" };

/** Christmas double-elimination: what each bracket game of this round should be, from the earlier rounds' results. */
function BracketPanel({ bracket, round, teams }) {
  const code = new Map(teams.map((t) => [t.teamId, t.code]));
  const name = (id) => code.get(id) ?? `Team ${id}`;
  if (!bracket || bracket.error) return <section className={styles.matchups} aria-label="Bracket"><p className={styles.note}>The bracket suggestions could not be loaded.</p></section>;
  const games = bracket.games.filter((g) => g.round === round);
  const provisional = bracket.provisionalRounds.length > 0;
  return (
    <section className={styles.matchups} aria-label="Bracket suggestions">
      <h2 className={styles.sub}>Bracket: Round {round}</h2>
      <p className={styles.note}>Suggestions from the earlier rounds' results. Nothing is saved until you save the matchups below.{provisional ? ` Scores for Round ${bracket.provisionalRounds.join(", ")} come from the live totals and are not frozen yet; check them before saving.` : ""}</p>
      <ul className={styles.pairs}>
        {games.map((g) => (
          <li key={g.id}>
            <strong>{g.id}</strong> {g.teams ? `${name(g.teams[0])} vs ${name(g.teams[1])}` : "-"}
            <span> {STATE_TEXT[g.state]}{g.state === "decided" ? `: ${name(g.winner)} won` : ""}{g.reason && !["decided", "suggested", "waiting"].includes(g.state) ? ` (${g.reason})` : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SOURCE_NOTE = {
  saved: "Saved matchups.",
  schedule: "Expected from the schedule, not saved yet.",
  none: "No matchups saved yet."
};

/** Four matchup slots for the window; an empty slot leaves its teams unpaired. */
function MatchupPanel({ teams, window, matchups, locked, onSaved, suggested = [] }) {
  const [slots, setSlots] = useState(() => toSlots(matchups.pairs));
  const [message, setMessage] = useState(null);
  const [pending, start] = useTransition();
  const ids = teams.map((t) => t.teamId);
  const codeOf = new Map(teams.map((t) => [t.teamId, t.code]));
  const { errors } = validatePairings(slots, ids, codeOf);
  const used = new Set(slots.flatMap((s) => [s.a, s.b]).filter(Boolean));
  const unpaired = teams.filter((t) => !used.has(t.teamId)).map((t) => `${t.code} (${t.teamId})`);
  const set = (index, side, value) => {
    setMessage(null);
    setSlots((current) => current.map((s, i) => (i === index ? { ...s, [side]: value ? Number(value) : null } : s)));
  };
  const save = () => start(async () => {
    const result = await saveMatchups({ seasonType: window.season_type, week: window.week, slots, version: matchups.version });
    // A save reloads the panel from the database, so the confirmation goes to the page status line.
    if (result.ok) { onSaved("Matchups saved."); return; }
    if (result.locked) { onSaved(result.error); return; }
    setMessage({ ok: false, text: result.error });
  });
  const useSuggested = () => { setMessage(null); setSlots((current) => addSuggestedPairs(current, suggested)); };
  const pick = (index, side) => (
    <select aria-label={`Matchup ${index + 1} ${side === "a" ? "first" : "second"} team`} value={slots[index][side] ?? ""} disabled={locked || pending}
      onChange={(e) => set(index, side, e.target.value)}>
      <option value="">-</option>
      {teams.map((t) => <option key={t.teamId} value={t.teamId}>{t.code} ({t.teamId})</option>)}
    </select>
  );
  return (
    <section className={styles.matchups} aria-label="Matchups">
      <h2 className={styles.sub}>Matchups</h2>
      <p className={styles.note}>{locked ? "Locked: matchups are read-only here." : SOURCE_NOTE[matchups.source]}</p>
      <ol className={styles.pairs}>
        {slots.map((_, i) => (
          <li key={i}>{pick(i, "a")}<span>vs</span>{pick(i, "b")}
            {locked ? null : <button type="button" className={styles.clear} disabled={pending || (!slots[i].a && !slots[i].b)} onClick={() => { set(i, "a", null); set(i, "b", null); }}>Clear</button>}
          </li>
        ))}
      </ol>
      {unpaired.length ? <p className={styles.note}>Not playing: {unpaired.join(", ")}</p> : null}
      {errors.length && !locked ? <p className={styles.error}>{errors.join(" ")}</p> : null}
      {!locked && suggested.length ? <button type="button" className={styles.clear} onClick={useSuggested} disabled={pending}>Add the bracket pairings that fit (not saved until you save; existing pairings stay)</button> : null}
      {locked ? null : <button type="button" className={styles.save} onClick={save} disabled={pending || errors.length > 0}>{pending ? "Saving..." : "Save matchups"}</button>}
      {message ? <p className={message.ok ? styles.ok : styles.error} role="status">{message.text}</p> : null}
    </section>
  );
}

export default function CommissionerClient({ data, weeks, viewer, bracket = null }) {
  const router = useRouter();
  const { window, teams, pairs, locked, lock } = data;
  const [copyText, setCopyText] = useState(null);
  const [status, setStatus] = useState(null);
  const [pending, start] = useTransition();
  const byId = new Map(teams.map((t) => [t.teamId, t]));
  const paired = new Set();
  const groups = [];
  for (const { teamId, opponentId } of pairs) {
    if (paired.has(teamId)) continue;
    if (opponentId && byId.has(opponentId) && !paired.has(opponentId)) { groups.push([teamId, opponentId]); paired.add(teamId); paired.add(opponentId); }
  }
  const unpaired = teams.filter((t) => !paired.has(t.teamId)).map((t) => t.teamId);
  const refresh = () => start(() => router.refresh());

  const savedRows = (team) => (team.saved ? team.slots.map((s) => {
    const p = team.roster.find((r) => r.playerId === s.playerId);
    // The league sheet uses last names only.
    return { gm: s.gm ?? "", player: p?.lastName ?? p?.name ?? "", college: p?.college ?? "" };
  }) : []);
  // The export always comes from the saved lineups in the latest server data.
  const exportGrid = () => {
    const stale = teams.flatMap((t) => t.slots.filter((s) => s.staleGame).map((s) => `${t.code} ${s.slot}`));
    if (stale.length) { setStatus(`Fix these saved game picks first: ${stale.join(", ")}.`); return null; }
    return buildGrid(teams.map((t) => ({ number: t.teamId, code: t.code, slots: savedRows(t) })));
  };
  // Excel refuses plain pasted text over merged cells, so the main route is a small .xlsx with the same merges.
  const downloadExcel = async () => {
    const grid = exportGrid();
    if (!grid) return;
    const blob = await buildXlsx(grid, "blob");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Lineups ${window.season_type} ${window.week}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setCopyText(null);
    setStatus("Downloaded. Open it, select B31 to AA51, Copy, then click B31 in the league workbook and Paste.");
  };
  // The Rosters sheet comes from the database (trades included), not from this week's lineups.
  const downloadRosters = () => start(async () => {
    const result = await getRosterSheet();
    if (!result.teams) { setStatus(result.error); return; }
    let grid;
    try { grid = buildRosterGrid(result.teams); } catch (error) { setStatus(error.message); return; }
    const blob = await buildXlsx(grid, "blob", ROSTER_LAYOUT);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "Rosters.xlsx";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setCopyText(null);
    setStatus("Downloaded. Open it, select B3 to J29, Copy, then click B3 on the Rosters sheet of the league workbook and Paste.");
  });
  const copyAll = async () => {
    const grid = exportGrid();
    if (!grid) return;
    const tsv = toTsv(grid);
    try {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([toHtml(grid)], { type: "text/html" }),
        "text/plain": new Blob([tsv], { type: "text/plain" })
      })]);
      setCopyText(null);
      setStatus("Copied as text. This only pastes into cells that are not merged; for the league workbook use Download for Excel.");
    } catch {
      setCopyText(tsv);
      setStatus("Could not use the clipboard. Select the text below and copy it.");
    }
  };
  const lockNow = () => {
    if (!confirm("Lock this week for good? Lineups can no longer be changed on this page.")) return;
    start(async () => {
      const result = await lockWindow({ seasonType: window.season_type, week: window.week });
      setStatus(result.ok ? "Week locked." : result.error);
      router.refresh();
    });
  };
  const missing = teams.filter((t) => !t.saved).map((t) => t.code);
  const card = (id) => <TeamCard key={id} team={byId.get(id)} window={window} locked={locked} onSaved={refresh} onLocked={refresh} />;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1>Lineup entry</h1>
        <button type="button" className={styles.download} onClick={downloadExcel} disabled={pending}>Download for Excel</button>
        <label>Week
          <select value={`${window.season_type}:${window.week}`} onChange={(e) => { const [type, week] = e.target.value.split(":"); router.push(`/commissioner?type=${type}&week=${week}`); }}>
            {weeks.map((w) => <option key={`${w.season_type}:${w.week}`} value={`${w.season_type}:${w.week}`}>{w.label} ({w.start_date} to {w.end_date})</option>)}
          </select>
        </label>
        {viewer === "commissioner" ? <form action={leaveCommissioner}><button type="submit">Leave</button></form> : null}
      </header>
      {locked ? <p className={styles.locked} role="status">Locked ({lock.reason === "manual" ? "by button" : "first tip-off"}). Lineups here are read-only; you can still download them.</p>
        : <p className={styles.note}>Locks automatically at the first tip-off of any saved lineup player{data.cutoff ? ` (currently ${new Date(data.cutoff).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET)` : ""}.</p>}
      <div className={styles.tools}>
        <button type="button" onClick={copyAll} disabled={pending} className={styles.secondary}>Copy as text</button>
        <button type="button" onClick={downloadRosters} disabled={pending} className={styles.secondary}>Download rosters</button>
        {locked ? null : <button type="button" onClick={lockNow} disabled={pending}>Lock week</button>}
        {missing.length ? <span className={styles.note}>Not saved yet: {missing.join(", ")}</span> : null}
        {status ? <span role="status">{status}</span> : null}
      </div>
      {/* Keyed by the saved rows and the lock, so a save, a reload or a lock starts the panel from the database again
          (a locked panel never shows unsaved edits as if they were the official pairings). */}
      {window.season_type === "christmas" ? <BracketPanel bracket={bracket} round={window.week} teams={teams} /> : null}
      <MatchupPanel key={`${window.season_type}:${window.week}:${locked}:${JSON.stringify(data.matchups.version)}`} teams={teams} window={window}
        suggested={bracket?.games ? bracket.games.filter((g) => g.round === window.week && g.teams && g.state !== "differs" && g.state !== "not-needed").map((g) => g.teams) : []}
        matchups={data.matchups} locked={locked} onSaved={(text) => { setStatus(text ?? null); refresh(); }} />
      {data.ignoredMoves?.length ? <p className={styles.error} role="alert">{data.ignoredMoves.length} roster move(s) name a player who was never drafted and were ignored (move ids {data.ignoredMoves.map((m) => m.id).join(", ")}). Check fantasy_roster_moves.</p> : null}
      {copyText ? <textarea className={styles.fallback} readOnly value={copyText} onFocus={(e) => e.target.select()} rows={8} /> : null}
      {/* Opponents sit side by side in the order [A, B, C, D...], so the 2-column view reads one matchup per row. */}
      {/* One parent for every card: when a team moves between paired and unpaired, React keeps its card
          (and any unsaved lineup edits) by key instead of rebuilding it. */}
      {/* A single array: React matches keys only within one list. */}
      <div className={styles.grid}>
        {[
          ...groups.flat().map(card),
          ...(unpaired.length ? [<h2 key="unpaired" className={`${styles.sub} ${styles.span}`}>Not paired yet</h2>] : []),
          ...unpaired.map(card)
        ]}
      </div>
    </div>
  );
}
