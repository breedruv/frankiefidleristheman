"use client";

import { useEffect, useState } from "react";

const storageKey = "scoreboard-highlight-today";

// A "Today" switch that colors the game lines of players whose counting game is today. The choice is kept in
// localStorage so it survives visits and the live refresh. The wrapper uses display: contents (set by the
// caller's className) so the children stay in the board's grid.
export default function TodayHighlight({ className, onClassName, toolbarClassName, buttonClassName, toolbar, children }) {
  const [on, setOn] = useState(false);
  useEffect(() => { try { setOn(localStorage.getItem(storageKey) === "on"); } catch {} }, []);
  const toggle = () => setOn((current) => {
    const next = !current;
    try { localStorage.setItem(storageKey, next ? "on" : "off"); } catch {}
    return next;
  });
  return (
    <div className={`${className} ${on ? onClassName : ""}`}>
      <div className={toolbarClassName}>
        {toolbar}
        <button type="button" className={buttonClassName} aria-pressed={on} onClick={toggle}
          title="Highlight players whose game is today">
          Today
        </button>
      </div>
      {children}
    </div>
  );
}
