import { latestLiveStatus } from "../../../lib/liveStats";
import { publicLiveStatus } from "../../../lib/publicLiveStatus.mjs";

export const dynamic = "force-dynamic";

// Public after the draft, so it returns only what the scoreboard label needs (no error text or counts of requests).
// Read-only: the PC collector (or the Supabase failover) refreshes live stats; page visits never contact ESPN.
export async function GET() {
  try {
    return Response.json(publicLiveStatus(await latestLiveStatus()));
  } catch (error) {
    console.error("Live stats status failed", error);
    return Response.json({ error: "Live stats status failed." }, { status: 500 });
  }
}
