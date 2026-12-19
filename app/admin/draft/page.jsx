import DraftTeamOrderEditor from "../../components/DraftTeamOrderEditor";
import { requireMember } from "../../../lib/requireMember";

export const dynamic = "force-dynamic";
export default async function DraftAdminPage() {
  await requireMember();
  return <div className="page"><div className="section-title"><div><span className="draft-countdown-kicker">Admin</span><h1>Draft setup</h1></div></div><DraftTeamOrderEditor /></div>;
}
