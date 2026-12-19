import PickGame from "../components/PickGame";
import { requireMember } from "../../lib/requireMember";

export const dynamic = "force-dynamic";
export default async function PicksPage() {
  await requireMember();
  return <PickGame />;
}

