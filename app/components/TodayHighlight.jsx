"use client";

import { useEffect, useState } from "react";

const storageKey = "scoreboard-highlight-today";

// A slide switch that colors the game lines of players whose counting game is still to come today. The choice is kept in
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
        <button type="button" role="switch" className={buttonClassName} aria-checked={on} onClick={toggle}>
          <span aria-hidden="true" />
          Highlight today&apos;s games
        </button>
      </div>
      {children}
    </div>
  );
}
