"""Fill missing college abbreviations (and other blank team fields) from ESPN.

The yearly roster sync stores full details only for pool teams, so non-pool opponents showed their full names.
Covers every team on the season's schedule that has no abbreviation. Only blank fields are filled.
Re-run after new opponents are added to the schedule. Dry run by default; --apply writes.
  python python/fill_team_names.py --season 2027
  python python/fill_team_names.py --season 2027 --apply
"""
import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from espn_config import ESPN_BASE  # noqa: E402
from espn_ingest import SupabaseRest, extract_team_fields, fetch_json, load_env_local, supabase_config  # noqa: E402


def select_all(client, table, params):
    rows = []
    while True:
        page = client.select(table, {**params, "limit": 1000, "offset": len(rows)})
        rows.extend(page)
        if len(page) < 1000:
            return rows


def merge(existing, found):
    """The stored row with its blank fields filled from ESPN."""
    return {key: existing.get(key) or value for key, value in found.items()} | {"team_id": existing["team_id"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--season", type=int, default=2027, help="ESPN season whose schedule is checked")
    parser.add_argument("--apply", action="store_true", help="Write teams")
    args = parser.parse_args()
    load_env_local()
    client = SupabaseRest(*supabase_config(), 60)

    stored = {t["team_id"]: t for t in select_all(client, "teams", {"select": "*", "order": "team_id"})}
    games = select_all(client, "games", {"select": "home_team_id,away_team_id", "season": f"eq.{args.season}", "order": "game_id"})
    scheduled = {team_id for game in games for team_id in (game["home_team_id"], game["away_team_id"]) if team_id}
    wanted = sorted(t for t in scheduled if not stored.get(t, {}).get("abbreviation"))
    if not wanted:
        print("Every scheduled team already has an abbreviation.")
        return

    directory = fetch_json(f"{ESPN_BASE}/teams?limit=1000", 30)["sports"][0]["leagues"][0]["teams"]
    listed = {int(row["team"]["id"]): row["team"] for row in directory}
    rows, unresolved = [], []
    for team_id in wanted:
        team = listed.get(team_id)
        if not team:
            try:
                team = fetch_json(f"{ESPN_BASE}/teams/{team_id}", 30).get("team")
            except Exception as error:  # one unknown opponent should not stop the rest
                print(f"  {team_id}: {error}")
            time.sleep(0.25)
        if not team or not team.get("abbreviation"):
            unresolved.append(team_id)
            continue
        found = extract_team_fields(team, team_id)
        rows.append(merge(stored.get(team_id) or {"team_id": team_id}, found))

    print(f"{len(wanted)} teams on the {args.season} schedule lack an abbreviation; ESPN supplies {len(rows)}.")
    for row in rows[:12]:
        print(f"  {row['abbreviation']:<6} {row['display_name']}")
    if unresolved:
        print("Unresolved team ids:", ", ".join(map(str, unresolved)))
    if not args.apply:
        print("Dry run: nothing written. Re-run with --apply.")
        return
    for start in range(0, len(rows), 500):
        client.upsert("teams", rows[start:start + 500], "team_id")
    print(f"Updated {len(rows)} teams.")


if __name__ == "__main__":
    main()
