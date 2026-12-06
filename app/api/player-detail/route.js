import { getPlayerGameLog } from "../../../lib/queries";
import { hasSupabase, supabase } from "../../../lib/supabase";
import { resolveGameOpponent } from "../../../lib/gameOpponent.mjs";
import { DRAFT_SEASON } from "../../../lib/draftRules.mjs";
import { currentMember } from "../../../lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request) {
  if (!(await currentMember())) return Response.json({ error: "Sign in as Andrew or Sam to continue." }, { status: 401 });
  const playerId = Number(new URL(request.url).searchParams.get("playerId"));
  if (!Number.isInteger(playerId)) return Response.json({ error: "A valid playerId is required." }, { status: 400 });
  const statsMode = new URL(request.url).searchParams.get("stats");
  const exhibition = statsMode === "exhibition";
  const combined = statsMode === "combined";
  // Default: the active draft's ESPN season. ?season=<earlier ESPN season> shows that season (e.g. 2026 = 2025-26).
  const requestedSeason = Number(new URL(request.url).searchParams.get("season"));
  const requestedLimit = Number(new URL(request.url).searchParams.get("limit"));
  const opponentId = Number(new URL(request.url).searchParams.get("opponentId"));
  const hasOpponent = Number.isInteger(opponentId) && opponentId > 0;
  const limit = hasOpponent ? 1 : Number.isInteger(requestedLimit) ? Math.max(1, Math.min(250, requestedLimit)) : 5;
  const sourceSeason = Number.isInteger(requestedSeason) && requestedSeason > 2000 ? requestedSeason : DRAFT_SEASON + 1;
  const played = (game, isExhibition) => game.minutes == null ? isExhibition : Number(game.minutes) > 0;
  let games = await getPlayerGameLog(playerId, 250);
  if (hasSupabase && supabase && games.length) {
    const { data: matchups, error: matchupError } = await supabase.from("games").select("game_id,season,is_exhibition,home_team_id,away_team_id,home_team_name,away_team_name").in("game_id", games.map((game) => Number(game.game_id)));
    if (matchupError) return Response.json({ error: "Unable to load game seasons." }, { status: 503 });
    const matchupByGame = new Map((matchups || []).map((row) => [Number(row.game_id), row]));
    games = games.filter((game) => {
      const matchup = matchupByGame.get(Number(game.game_id));
      const isExhibition = Boolean(matchup?.is_exhibition);
      const opponent = Number(matchup?.home_team_id) === Number(game.team_id) ? matchup?.away_team_id : matchup?.home_team_id;
      return (combined || isExhibition === exhibition) && (hasOpponent || Number(matchup?.season) === sourceSeason) && played(game, isExhibition) && (!hasOpponent || Number(opponent) === opponentId);
    }).slice(0, limit);
    if (!games.length) return Response.json({ games: [] });
    const gameIds = games.map((game) => Number(game.game_id));
    const [{ data: shooting }, directory] = await Promise.all([
      supabase.from("player_games").select("game_id,ftm,fta,starter").eq("player_id", playerId).in("game_id", gameIds),
      fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?limit=500", { next: { revalidate: 86400 } })
        .then((response) => response.ok ? response.json() : null).catch(() => null)
    ]);
    const shootingByGame = new Map((shooting || []).map((row) => [Number(row.game_id), row]));
    const teams = directory?.sports?.[0]?.leagues?.[0]?.teams?.map((entry) => entry.team) || [];
    games = games.map((game) => resolveGameOpponent({ ...game, is_exhibition: Boolean(matchupByGame.get(Number(game.game_id))?.is_exhibition), ...(shootingByGame.get(Number(game.game_id)) || {}) }, matchupByGame.get(Number(game.game_id)), teams));
  } else games = games.filter((game) => (combined || Boolean(game.is_exhibition) === exhibition) && (hasOpponent || Number(game.season) === sourceSeason) && played(game, Boolean(game.is_exhibition)) && (!hasOpponent || Number(game.opponent_id) === opponentId)).slice(0, limit);
  return Response.json({ games });
}
