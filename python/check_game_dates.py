"""Read-only check: game dates must agree with the schedule (db/game-date-sync.sql).

Compares games.game_date with the Eastern day of games.game_datetime, and player_games.game_date with games.game_date.
Prints mismatches and exits 1 if any. Uses SUPABASE_SERVICE_ROLE_KEY from .env.local (never printed).
Usage: python python/check_game_dates.py
"""
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

ET = ZoneInfo("America/New_York")


def load_env():
    env = {}
    for line in (Path(__file__).resolve().parent.parent / ".env.local").read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"')
    return env


def pull(url, headers, table, columns):
    rows, offset = [], 0
    while True:
        page = requests.get(f"{url}/rest/v1/{table}", headers={**headers, "Range": f"{offset}-{offset + 999}"},
                            params={"select": columns, "order": "game_id"}, timeout=60).json()
        rows += page
        if len(page) < 1000:
            return rows
        offset += 1000


def main():
    env = load_env()
    url = env.get("NEXT_PUBLIC_SUPABASE_URL") or env["SUPABASE_URL"]
    key = env["SUPABASE_SERVICE_ROLE_KEY"]
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    games = pull(url, headers, "games", "game_id,game_date,game_datetime")
    schedule = {g["game_id"]: g["game_date"] for g in games}
    bad = []
    for g in games:
        if g["game_datetime"]:
            eastern = datetime.fromisoformat(g["game_datetime"].replace("Z", "+00:00")).astimezone(ET).date().isoformat()
            if eastern != g["game_date"]:
                bad.append(("games", g["game_id"], g["game_date"], eastern))
    for table in ("player_games", "live_player_games"):
        for row in pull(url, headers, table, "game_id,game_date"):
            expected = schedule.get(row["game_id"])
            if expected and expected != row["game_date"]:
                bad.append((table, row["game_id"], row["game_date"], expected))
    for table, game_id, stored, expected in sorted(set(bad)):
        print(f"{table}: game {game_id} stored {stored}, expected {expected}")
    print(f"{len(bad)} mismatched rows")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
