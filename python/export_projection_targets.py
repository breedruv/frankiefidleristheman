"""Export the player/game list the ML model should project (read-only; nothing is written to the database).

One row per drafted player and upcoming regular game of their college team, with the site's ids, for checking
that the model's output (scripts/import-projections.js) covers them. Run on any PC that has the Supabase URL and
key in .env.local.

  python python/export_projection_targets.py                 (next 7 days, written to projection_targets.csv)
  python python/export_projection_targets.py --days 14 --out C:/path/targets.csv
"""
import argparse
import csv
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

DRAFT_SEASON = 2026  # fantasy season; ESPN's source season for games is separate (2027)
FIELDS = ["player_id", "player", "fantasy_team", "college_team_id", "game_id", "game_datetime", "home_away", "opponent_id", "opponent_name"]


def build_targets(selections, players, games):
    """selections: draft_selections rows; players: players rows; games: games rows. Returns CSV-ready dicts."""
    by_college = {}
    for game in games:
        if game.get("is_exhibition") or "postpone" in (game.get("status") or "").lower() or "cancel" in (game.get("status") or "").lower():
            continue
        by_college.setdefault(game["home_team_id"], []).append((game, "Home"))
        by_college.setdefault(game["away_team_id"], []).append((game, "Away"))
    people = {int(p["player_id"]): p for p in players}
    rows = []
    for pick in selections:
        person = people.get(int(pick["player_id"]))
        if not person or not person.get("team_id"):
            continue
        for game, side in by_college.get(person["team_id"], []):
            home = side == "Home"
            rows.append({
                "player_id": int(person["player_id"]),
                "player": f"{person.get('first_name') or ''} {person.get('last_name') or ''}".strip(),
                "fantasy_team": pick.get("team_code"),
                "college_team_id": person["team_id"],
                "game_id": game["game_id"],
                "game_datetime": game.get("game_datetime"),
                "home_away": side,
                "opponent_id": game["away_team_id"] if home else game["home_team_id"],
                "opponent_name": game["away_team_name"] if home else game["home_team_name"],
            })
    rows.sort(key=lambda r: (r["game_datetime"] or "", r["player"]))
    return rows


def main():
    from espn_ingest import SupabaseRest, load_env_local, supabase_config

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--days", type=int, default=7, help="How many days ahead (default 7)")
    parser.add_argument("--out", type=Path, default=Path("projection_targets.csv"))
    args = parser.parse_args()

    load_env_local()
    client = SupabaseRest(*supabase_config(), 60)
    selections = client.select("draft_selections", {"select": "player_id,team_code", "season": f"eq.{DRAFT_SEASON}", "limit": 1000})
    ids = sorted({str(int(s["player_id"])) for s in selections})
    players = client.select_in("players", "player_id", ids, "player_id,first_name,last_name,team_id")
    team_ids = sorted({str(p["team_id"]) for p in players if p.get("team_id")})
    start = datetime.now(timezone.utc)
    end = start + timedelta(days=args.days)
    games = []
    for column in ("home_team_id", "away_team_id"):
        games += client.select("games", {
            "select": "game_id,game_datetime,status,is_exhibition,home_team_id,home_team_name,away_team_id,away_team_name",
            column: f"in.({','.join(team_ids)})", "game_datetime": f"gte.{start.isoformat()}",
            "and": f"(game_datetime.lt.{end.isoformat()})", "limit": 5000})
    unique = {g["game_id"]: g for g in games}
    rows = build_targets(selections, players, list(unique.values()))
    with args.out.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Wrote {len(rows)} player-game rows ({len({r['player_id'] for r in rows})} players, {len({r['game_id'] for r in rows})} games) to {args.out}")


if __name__ == "__main__":
    main()
