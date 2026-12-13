import { redirect } from "next/navigation";
import { currentMember } from "../../lib/auth";
import { loadTradeTracker } from "../../lib/tradeTrackerData";
import Rankings from "./Rankings";
import styles from "./TradeTracker.module.css";

export const dynamic = "force-dynamic";

export default async function TradeTrackerPage() {
  if (!(await currentMember())) redirect("/login");
  let players = [];
  let error = "";
  try {
    players = await loadTradeTracker();
  } catch (cause) {
    console.error("Trade tracker", cause.message);
    error = "Unable to load player stats. Refresh to try again.";
  }

  return (
    <div className={`page ${styles.page}`}>
      <div className="section-title">
        <h2>Trade Tracker</h2>
        <p className="section-subtitle">Every drafted player, ranked against the rest.</p>
      </div>
      {error ? <p className="card" role="alert">{error}</p>
        : !players.length ? <p className="card">No drafted players yet.</p>
        : <Rankings players={players} />}
    </div>
  );
}
