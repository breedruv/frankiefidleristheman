import { loadResults } from "../../../lib/resultsData";
import { describeResult, effectiveResult, freezeLabel } from "../../../lib/matchupResults.mjs";
import { confirmResultsWindow, setResultOverride } from "./resultsActions";

const eastern = (value) => value
  ? new Date(value).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET"
  : "never";

function WindowFields({ w }) {
  return (
    <>
      <input type="hidden" name="season" value={w.season} />
      <input type="hidden" name="season_type" value={w.season_type} />
      <input type="hidden" name="week" value={w.week} />
    </>
  );
}

function stateLine(w) {
  if (w.state === "frozen") return `Frozen ${eastern(w.frozen_at)} by ${w.frozen_by === "schedule" ? "the 6:00 AM run" : w.frozen_by}.`;
  if (w.state === "needs_confirmation") {
    const why = w.late ? "The recorder missed the 6:00 AM freeze" : "This window ended before recording began";
    return `${why}. These scores are from ${eastern(w.last_captured_at)}: check them, then confirm to freeze. Setting a winner does not confirm the window.`;
  }
  return `Live, last updated ${eastern(w.last_captured_at)}. Freezes ${w.week_info ? freezeLabel(w.week_info.end_date) : "after the window ends"}.`;
}

/** Member-only results list (Admin → Weeks) until the Christmas and Regular Season pages replace it. */
export default async function ResultsSection({ message }) {
  let loaded;
  try { loaded = await loadResults(); } catch (error) {
    // Keep the rest of Admin usable before db/matchup-results.sql is run.
    return (
      <section className="section" id="results">
        <div className="section-title"><h2>Matchup results</h2></div>
        <p className="card">Results are not available: {error.message}. Run db/matchup-results.sql in Supabase if it has not been run.</p>
      </section>
    );
  }
  const { windows, lastRun, teams } = loaded;
  const codeOf = new Map(teams.map((t) => [t.fantasy_team_id, `${t.short_code} (${t.fantasy_team_id})`]));
  const name = (id) => codeOf.get(id) ?? `Team ${id}`;
  return (
    <section className="section" id="results">
      <div className="section-title">
        <h2>Matchup results</h2>
        <span className="section-subtitle">
          Recorded every 15 minutes; frozen at 6:00 AM ET the day after each window. Last run: {lastRun ? `${eastern(lastRun.ran_at)}${lastRun.errors?.length ? ` with ${lastRun.errors.length} error(s)` : ""}` : "never"}.
        </span>
      </div>
      {message ? <p className="card" role="status">{message}</p> : null}
      {windows.length === 0 ? <p className="card">No results recorded yet.</p> : null}
      {windows.map((w) => (
        <div className="card" key={`${w.season}:${w.season_type}:${w.week}`} style={{ marginBottom: "1rem" }}>
          <strong>{w.week_info?.label || `${w.season_type} ${w.week}`}</strong>
          <p>{stateLine(w)}</p>
          {w.state === "needs_confirmation" ? (
            <form action={confirmResultsWindow}>
              <WindowFields w={w} />
              <input type="hidden" name="snapshot" value={w.snapshot || ""} />
              <button className="solid-pill" type="submit">Confirm and freeze</button>
            </form>
          ) : null}
          <table className="table" style={{ marginTop: "0.75rem" }}>
            <thead>
              <tr><th>Matchup</th><th>Starters</th><th>T1</th><th>T2</th><th>Result</th><th>Override</th></tr>
            </thead>
            <tbody>
              {w.results.map((r) => {
                const a = w.scores.get(r.team_a) || {};
                const b = w.scores.get(r.team_b) || {};
                const ow = (s) => (w.season_type === "regular" && s.overall_win ? " (OW)" : "");
                return (
                  <tr key={`${r.team_a}-${r.team_b}`}>
                    <td>{name(r.team_a)} vs {name(r.team_b)}</td>
                    <td>{a.starter_points ?? "–"}{ow(a)} – {b.starter_points ?? "–"}{ow(b)}</td>
                    <td>{a.t1_points ?? "–"} – {b.t1_points ?? "–"}</td>
                    <td>{a.t2_points ?? "–"} – {b.t2_points ?? "–"}</td>
                    <td>
                      {describeResult(r, codeOf)}
                      {r.inputs_changed ? <div style={{ color: "#fbbf24" }}>Lineup or pairing changed after the freeze: check this result.</div> : null}
                    </td>
                    <td>
                      <form action={setResultOverride} style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                        <WindowFields w={w} />
                        <input type="hidden" name="team_a" value={r.team_a} />
                        <input type="hidden" name="team_b" value={r.team_b} />
                        <input type="hidden" name="version" value={r.version} />
                        <select name="winner" defaultValue={effectiveResult(r).winner ?? r.team_a} aria-label={`Winner of ${name(r.team_a)} vs ${name(r.team_b)}`}>
                          <option value={r.team_a}>{name(r.team_a)}</option>
                          <option value={r.team_b}>{name(r.team_b)}</option>
                        </select>
                        <button className="ghost-pill" type="submit">Set winner</button>
                      </form>
                      {r.override_winner ? (
                        <form action={setResultOverride}>
                          <WindowFields w={w} />
                          <input type="hidden" name="team_a" value={r.team_a} />
                          <input type="hidden" name="team_b" value={r.team_b} />
                          <input type="hidden" name="version" value={r.version} />
                          <input type="hidden" name="winner" value="" />
                          <button className="ghost-pill" type="submit">Reopen (clear override)</button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {w.results.length === 0 ? <tr><td colSpan={6}>No matchups saved for this window.</td></tr> : null}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
