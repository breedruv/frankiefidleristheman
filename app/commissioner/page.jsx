import { commissionerAccess, pinConfigured } from "../../lib/commissionerAuth";
import { defaultWeek, listWeeks, loadWindow } from "../../lib/commissionerData";
import { loadBracket } from "../../lib/bracketData";
import { hasSupabase } from "../../lib/supabase";
import { enterPin } from "./actions";
import CommissionerClient from "./CommissionerClient";
import styles from "./commissioner.module.css";

export const metadata = { title: "Lineup entry", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

function PinGate({ wrong, disabled }) {
  return (
    <div className={styles.gate}>
      <h1>Lineup entry</h1>
      {disabled ? <p>This page is not switched on.</p> : (
        <form action={enterPin}>
          <label htmlFor="pin">PIN</label>
          <input id="pin" name="pin" type="password" inputMode="numeric" autoComplete="off" maxLength={4} pattern="\d{4}" required autoFocus />
          <button type="submit">Enter</button>
          {wrong ? <p className={styles.error} role="alert">That PIN is not right.</p> : null}
        </form>
      )}
    </div>
  );
}

export default async function CommissionerPage({ searchParams }) {
  const params = await searchParams;
  const access = await commissionerAccess();
  if (!access) return <PinGate wrong={params?.pin === "wrong"} disabled={!pinConfigured()} />;
  if (!hasSupabase) return <div className={styles.gate}><p>The database is not connected.</p></div>;

  let weeks = [];
  let data = null;
  let problem = null;
  try {
    weeks = await listWeeks();
    const chosen = weeks.find((w) => w.season_type === params?.type && String(w.week) === params?.week) || defaultWeek(weeks);
    data = chosen ? await loadWindow(chosen.season_type, chosen.week) : null;
  } catch (error) {
    problem = /fantasy_window_locks/.test(error.message) ? "The lock table has not been created yet (run db/commissioner-lineups.sql)." : "Could not load this week.";
  }
  if (problem || !data) return <div className={styles.gate}><p className={styles.error}>{problem || "No scoring windows are set up."}</p></div>;
  // Plain data only: no games list, and position sets become arrays.
  const clientData = {
    ...data, games: undefined,
    teams: data.teams.map((t) => ({ ...t, roster: t.roster.map((p) => ({ ...p, letters: [...p.letters] })) }))
  };
  // Christmas suggestions are advice only; a failed read never blocks the page.
  let bracket = null;
  if (data.window.season_type === "christmas") {
    try { bracket = await loadBracket(); } catch { bracket = { error: true }; }
  }
  return <CommissionerClient key={`${data.window.season_type}-${data.window.week}`} data={clientData} weeks={weeks} viewer={access.kind} bracket={bracket} />;
}
