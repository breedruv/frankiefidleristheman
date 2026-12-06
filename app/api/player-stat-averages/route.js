import { getPlayerStatAverages } from "../../../lib/queries";
import { currentMember } from "../../../lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!(await currentMember())) return Response.json({ error: "Sign in as Andrew or Sam to continue." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const season = Number(params.get("season") || 2025);
  if (!Number.isInteger(season)) return Response.json({ error: "Invalid season." }, { status: 400 });
  const rows = await getPlayerStatAverages(season);
  return Response.json({ rows });
}
