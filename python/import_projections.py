"""Import player points projections from the ML model's CSV into player_projections.

Advisory only (tasks/projections-matchup.md): projections never affect scoring. Run db/player-projections.sql first.
Dry run by default; --apply writes. Safe to re-run: the same player, game, model_version and run_at is stored once.

CSV columns (header row required):
  player_id, game_id, projected_pts, model_version, run_at
run_at is optional (an ISO timestamp; a time with no zone counts as UTC). When it is blank the time of this import is used,
the same for every row in the file.

  python python/import_projections.py projections.csv
  python python/import_projections.py projections.csv --apply
"""
import argparse
import csv
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

REQUIRED = ["player_id", "game_id", "projected_pts", "model_version"]
MAX_ERRORS = 20


def parse_run_at(text, default):
    text = (text or "").strip()
    if not text:
        return default
    parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def parse_csv(text, now=None):
    """Returns (rows, errors). Rows are dicts ready to upsert; any error means nothing should be written."""
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    header = [(name or "").strip() for name in (reader.fieldnames or [])]
    missing = [name for name in REQUIRED if name not in header]
    if missing:
        return [], [f"Missing column(s): {', '.join(missing)}"]
    rows, errors, seen = [], [], set()
    for number, raw in enumerate(reader, start=2):
        record = {(key or "").strip(): (value or "").strip() for key, value in raw.items()}
        try:
            player_id, game_id = int(record["player_id"]), int(record["game_id"])
            if player_id <= 0 or game_id <= 0:
                raise ValueError("ids must be positive")
            points = round(float(record["projected_pts"]), 1)
            if not 0 <= points <= 100:
                raise ValueError("projected_pts must be between 0 and 100")
            version = record["model_version"]
            if not 1 <= len(version) <= 40:
                raise ValueError("model_version must be 1 to 40 characters")
            run_at = parse_run_at(record.get("run_at"), now).isoformat()
        except (ValueError, KeyError) as error:
            errors.append(f"Row {number}: {error}")
            continue
        key = (player_id, game_id, version, run_at)
        if key in seen:
            errors.append(f"Row {number}: duplicate of an earlier row (player {player_id}, game {game_id})")
            continue
        seen.add(key)
        rows.append({"player_id": player_id, "game_id": game_id, "projected_pts": points, "model_version": version, "run_at": run_at})
    if not rows and not errors:
        errors.append("The file has no data rows.")
    return rows, errors[:MAX_ERRORS]


def unknown_ids(client, table, column, values):
    """Ids in `values` that are not in the table (read-only check, in chunks)."""
    found = set()
    values = sorted(values)
    for start in range(0, len(values), 200):
        chunk = [str(v) for v in values[start:start + 200]]
        found.update(int(row[column]) for row in client.select_in(table, column, chunk))
    return sorted(set(values) - found)


def main():
    from espn_ingest import SupabaseRest, load_env_local, supabase_config

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("file", type=Path, help="Projections CSV")
    parser.add_argument("--apply", action="store_true", help="Write player_projections")
    args = parser.parse_args()

    rows, errors = parse_csv(args.file.read_text(encoding="utf-8"))
    if errors:
        print("Nothing written. Fix the file:")
        for error in errors:
            print(" -", error)
        sys.exit(1)
    load_env_local()
    client = SupabaseRest(*supabase_config(), 60)
    bad_players = unknown_ids(client, "players", "player_id", {r["player_id"] for r in rows})
    bad_games = unknown_ids(client, "games", "game_id", {r["game_id"] for r in rows})
    if bad_players or bad_games:
        print("Nothing written. Unknown ids:")
        if bad_players:
            print(" - player_id:", ", ".join(map(str, bad_players[:20])))
        if bad_games:
            print(" - game_id:", ", ".join(map(str, bad_games[:20])))
        sys.exit(1)
    versions = sorted({r["model_version"] for r in rows})
    print(f"{len(rows)} projections, {len({r['player_id'] for r in rows})} players, {len({r['game_id'] for r in rows})} games, model {', '.join(versions)}.")
    if not args.apply:
        print("Dry run: nothing written. Re-run with --apply.")
        return
    client.upsert("player_projections", rows, "player_id,game_id,model_version,run_at")
    client.update_sync_log("projections_import", json.dumps({"rows": len(rows), "model_versions": versions}))
    print(f"Wrote {len(rows)} projections.")


if __name__ == "__main__":
    main()
