"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { leaveCommissioner, lockWindow, saveTeamLineup } from "./actions";
import { SLOTS } from "../../lib/lineupRules.mjs";
import { buildGrid, toHtml, toTsv } from "../../lib/lineupGrid.mjs";
import styles from "./commissioner.module.css";

const slotLabel = (slot) => SLOTS.find((s) => s.slot === slot)?.label ?? slot;
const norm = (text) => text.toLowerCase().replace(/[^a-z0-9 ]/g, "");

function PlayerBox({ roster, taken, value, onChange, inputRef, onDone }) {
  const [text, setText] = useState(value ? roster.find((p) => p.playerId === value)?.name ?? "" : "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const matches = useMemo(() => {
    const wanted = norm(text);
    return roster.filter((p) => !taken.has(p.playerId) && (!wanted || norm(`${p.name} ${p.college}`).includes(wanted)))
      .sort((a, b) => Number(norm(b.name).startsWith(wanted)) - Number(norm(a.name).startsWith(wanted)));
  }, [roster, taken, text]);
  const choose = (player, advance) => {
    setText(player.name);
    setOpen(false);
    onChange(player.playerId);
    if (advance) onDone?.();
  };
  const keyDown = (event) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, matches.length - 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (event.key === "Escape") setOpen(false);
    else if ((event.key === "Enter" || event.key === "Tab") && text && !value && matches.length) {
      if (event.key === "Enter") event.preventDefault();
      choose(matches[Math.min(active, matches.length - 1)], event.key === "Enter");
    } else if (event.key === "Enter") event.preventDefault();
  };
  return (
    <div className={styles.box}>
      <input ref={inputRef} value={text} placeholder="Type a name" autoComplete="off" role="combobox" aria-expanded={open}
        className={value ? styles.picked : ""}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); if (value) onChange(null); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onKeyDown={keyDown} />
      {open && !value && matches.length ? (
        <ul className={styles.list} role="listbox">
          {matches.slice(0, 8).map((p, i) => (
            <li key={p.playerId} role="option" aria-selected={i === active} className={i === active ? styles.active : ""}
              onMouseDown={(e) => { e.preventDefault(); choose(p, true); }}>
              {p.name} <span>{p.college}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TeamCard({ team, window, locked, onSaved }) {
  const [entries, setEntries] = useState(team.slots.map((s) => ({ slot: s.slot, playerId: s.playerId, gm: s.gm ?? "" })));
  const [version, setVersion] = useState(team.version);
  const [message, setMessage] = useState(null);
  const [pending, start] = useTransition();
  const refs = useRef([]);
  const byId = new Map(team.roster.map((p) => [p.playerId, p]));
  const set = (index, patch) => setEntries((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const save = () => start(async () => {
    const result = await saveTeamLineup({ seasonType: window.season_type, week: window.week, teamId: team.teamId, version, entries });
    if (result.ok) {
      setVersion(result.version);
      setMessage({ ok: true, text: "Saved" });
      onSaved(team.teamId, entries.map((e) => ({ gm: e.gm === "" ? "" : String(e.gm), player: byId.get(e.playerId)?.name ?? "", college: byId.get(e.playerId)?.college ?? "" })));
    } else setMessage({ ok: false, text: result.error });
  });
  return (
    <section className={styles.card} aria-label={`${team.code} lineup`}>
      <h3>{team.teamId} {team.code} <small>{team.saved || version ? "saved" : "not entered"}</small></h3>
      {entries.map((entry, i) => {
        const taken = new Set(entries.filter((_, j) => j !== i).map((e) => e.playerId).filter(Boolean));
        const player = byId.get(entry.playerId);
        const slotDef = SLOTS[i];
        const mismatch = player && slotDef.letter && player.letters.length && !player.letters.includes(slotDef.letter);
        return (
          <div className={styles.row} key={entry.slot}>
            <span className={styles.slot}>{slotLabel(entry.slot)}</span>
            <input className={styles.gm} aria-label={`${entry.slot} game number`} value={entry.gm} placeholder="gm" inputMode="numeric"
              disabled={locked} onChange={(e) => set(i, { gm: e.target.value })} />
            {locked ? <span className={styles.fixed}>{player?.name ?? "-"}</span> : (
              <PlayerBox key={entry.slot} roster={team.roster} taken={taken} value={entry.playerId}
                inputRef={(el) => { refs.current[i] = el; }} onChange={(id) => set(i, { playerId: id })}
                onDone={() => refs.current[i + 1]?.focus()} />
            )}
            <span className={styles.college}>{player?.college ?? ""}</span>
            {mismatch ? <span className={styles.warn} title={`Listed ${player.letters.join("/")}`}>!</span> : null}
            {team.slots[i].staleGame && !locked ? <span className={styles.warn} title="Saved game is no longer in this window's schedule">?</span> : null}
          </div>
        );
      })}
      {locked ? null : <button type="button" className={styles.save} onClick={save} disabled={pending}>{pending ? "Saving..." : "Save lineup"}</button>}
      {message ? <p className={message.ok ? styles.ok : styles.error} role="status">{message.text}</p> : null}
    </section>
  );
}

export default function CommissionerClient({ data, weeks, viewer }) {
  const router = useRouter();
  const { window, teams, pairs, locked, lock } = data;
  // Persisted lineups only: updated when a save succeeds, never from unsaved typing.
  const [saved, setSaved] = useState(() => Object.fromEntries(teams.map((t) => [t.teamId, t.saved
    ? t.slots.map((s) => { const p = t.roster.find((r) => r.playerId === s.playerId); return { gm: s.gm ?? "", player: p?.name ?? "", college: p?.college ?? "" }; })
    : []])));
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

  const onSaved = (teamId, rows) => setSaved((s) => ({ ...s, [teamId]: rows }));
  const copyAll = async () => {
    const grid = buildGrid(teams.map((t) => ({ number: t.teamId, code: t.code, slots: saved[t.teamId] || [] })));
    const tsv = toTsv(grid);
    try {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([toHtml(grid)], { type: "text/html" }),
        "text/plain": new Blob([tsv], { type: "text/plain" })
      })]);
      setCopyText(null);
      setStatus("Copied. Click cell B31 in the workbook and paste.");
    } catch {
      setCopyText(tsv);
      setStatus("Could not use the clipboard. Select the text below, copy it and paste at B31.");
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
  const missing = teams.filter((t) => !saved[t.teamId]?.length).map((t) => t.code);
  const card = (id) => <TeamCard key={id} team={byId.get(id)} window={window} locked={locked} onSaved={onSaved} />;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1>Lineup entry</h1>
        <label>Week
          <select value={`${window.season_type}:${window.week}`} onChange={(e) => { const [type, week] = e.target.value.split(":"); router.push(`/commissioner?type=${type}&week=${week}`); }}>
            {weeks.map((w) => <option key={`${w.season_type}:${w.week}`} value={`${w.season_type}:${w.week}`}>{w.label} ({w.start_date} to {w.end_date})</option>)}
          </select>
        </label>
        {viewer === "commissioner" ? <form action={leaveCommissioner}><button type="submit">Leave</button></form> : null}
      </header>
      {locked ? <p className={styles.locked} role="status">Locked ({lock.reason === "manual" ? "by button" : "first tip-off"}). Lineups here are read-only; use Copy all.</p>
        : <p className={styles.note}>Locks automatically at the first tip-off of any saved lineup player{data.cutoff ? ` (now ${new Date(data.cutoff).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET)` : ""}.</p>}
      <div className={styles.tools}>
        <button type="button" onClick={copyAll}>Copy all</button>
        {locked ? null : <button type="button" onClick={lockNow} disabled={pending}>Lock week</button>}
        {missing.length ? <span className={styles.note}>Not saved yet: {missing.join(", ")}</span> : null}
        {status ? <span role="status">{status}</span> : null}
      </div>
      {copyText ? <textarea className={styles.fallback} readOnly value={copyText} onFocus={(e) => e.target.select()} rows={8} /> : null}
      {groups.map(([a, b]) => <div className={styles.pair} key={`${a}-${b}`}>{card(a)}{card(b)}</div>)}
      {unpaired.length ? <h2 className={styles.sub}>Not paired yet</h2> : null}
      {unpaired.length ? <div className={styles.pair}>{unpaired.map(card)}</div> : null}
    </div>
  );
}
