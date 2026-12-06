"""Import the league's weekly lineup workbook (.xls) into fantasy_lineups.

Reads only the Scoreboard sheet: eight blocks headed "<team number> <code>", each with slot, gm, player and
college columns. Teams are matched by code (numbers are redrawn yearly), players only against that team's roster.
A blank gm stores no game id, so the player's first game actually played counts; "2" stores the second game the
player's college is scheduled to play in the window.

Preview by default; --apply writes all eight lineups.
  python python/import_lineups.py "C:/Users/.../Lineups.xls" --season-type christmas --week 1
  python python/import_lineups.py <file> --season-type christmas --week 1 --apply
Unmatched names are asked about in the terminal, or given up front:
  --pick "SL:Dulijovic=Djulovic"     sheet name = roster player (name or player id)
  --game "SL:T1=2"                   slot = scheduled game number, or "none"
"""
import argparse
import difflib
import re
import sys
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
from espn_ingest import SupabaseRest, load_env_local, supabase_config  # noqa: E402

SLOTS = ["C", "F1", "F2", "G1", "G2", "T1", "T2"]
COLUMNS = {"C": "center", "F1": "forward1", "F2": "forward2", "G1": "guard1", "G2": "guard2", "T1": "t1", "T2": "t2"}
SHEET_LABELS = ["C", "F", "F", "G", "G", "T1", "T2"]
SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}


def normalize(name):
    tokens = re.sub(r"[^a-z0-9 ]+", "", re.sub(r"[-_/]+", " ", str(name or "").lower())).split()
    while len(tokens) > 1 and tokens[-1] in SUFFIXES:
        tokens.pop()
    return " ".join(tokens)


def team_key(code):
    return re.sub(r"[^a-z0-9]", "", str(code or "").lower())


def cell(grid, row, column):
    if row < len(grid) and column < len(grid[row]):
        value = grid[row][column]
        return value.strip() if isinstance(value, str) else value
    return ""


def parse_gm(value):
    """(game number or None, opponent text). Blank means no specific game."""
    if value in ("", None):
        return None, ""
    if isinstance(value, (int, float)):
        if value != int(value) or value < 1:
            raise ValueError(f"unreadable game value {value!r}")
        return int(value), ""
    found = re.fullmatch(r"\s*(\d+)\s*(?:\(([^)]*)\))?\s*", str(value))
    if not found or int(found.group(1)) < 1:
        raise ValueError(f"unreadable game value {value!r}")
    return int(found.group(1)), (found.group(2) or "").strip()


def parse_blocks(grid, codes):
    """Find each team block wherever it sits. Returns {team code: {number, slots: {slot: row}}}."""
    known = {team_key(code): code for code in codes}
    blocks = {}
    for r, row in enumerate(grid):
        for c, value in enumerate(row):
            found = re.fullmatch(r"\s*(\d+)\s+(.+?)\s*", value) if isinstance(value, str) else None
            if not found or team_key(found.group(2)) not in known or str(cell(grid, r + 1, c + 1)).lower() != "gm":
                continue
            code = known[team_key(found.group(2))]
            if code in blocks:
                raise ValueError(f"Two lineup blocks for {code}.")
            rows = []
            for line in range(r + 2, r + 14):
                label = str(cell(grid, line, c)).upper()
                if label == "TOTAL" or len(rows) == 7:
                    if len(rows) == 7:
                        break
                    continue
                if label == SHEET_LABELS[len(rows)]:
                    rows.append({"name": str(cell(grid, line, c + 2)), "gm": cell(grid, line, c + 1),
                                 "college": str(cell(grid, line, c + 4))})
            if len(rows) != 7:
                raise ValueError(f"{code}: expected rows {', '.join(SHEET_LABELS)}.")
            blocks[code] = {"number": int(found.group(1)), "slots": dict(zip(SLOTS, rows))}
    missing = [code for code in codes if code not in blocks]
    if missing:
        raise ValueError(f"No lineup block found for: {', '.join(missing)}")
    return blocks


def name_matches(player, sheet_name):
    wanted = normalize(sheet_name)
    tokens = normalize(player["name"]).split()
    return bool(wanted) and any(" ".join(tokens[start:]) == wanted for start in range(len(tokens)))


def college_matches(text, names):
    """Loose check of free-text college ("Illini", "Bay", "UNC") against a team's names."""
    wanted = team_key(text)
    if not wanted:
        return False
    for name in names:
        if not name:
            continue
        words = re.sub(r"[^a-z0-9 ]+", " ", str(name).lower()).split()
        starts = ["".join(words[index:]) for index in range(len(words))]
        if any(start.startswith(wanted) for start in starts) or wanted == "".join(word[0] for word in words):
            return True
    return False


def match_player(roster, name, college):
    """The single roster player for a sheet name, or None when a person has to choose."""
    found = [player for player in roster if name_matches(player, name)]
    if len(found) > 1:
        found = [player for player in found if college_matches(college, player["college_names"])]
    return found[0] if len(found) == 1 else None


def rank_choices(roster, name):
    wanted = normalize(name)

    def score(player):
        tokens = normalize(player["name"]).split()
        parts = [" ".join(tokens[start:]) for start in range(len(tokens))]
        return max((difflib.SequenceMatcher(None, wanted, part).ratio() for part in parts), default=0)

    return sorted(roster, key=score, reverse=True)


def eastern_day(game):
    """The tip's Eastern calendar day; stored game_date can hold the UTC day."""
    tip = game.get("game_datetime")
    if not tip:
        return game.get("game_date")
    return datetime.fromisoformat(tip.replace("Z", "+00:00")).astimezone(ZoneInfo("America/New_York")).date().isoformat()


def games_in_window(games, start, end):
    dated = [{**game, "game_date": eastern_day(game)} for game in games]
    return [game for game in dated if start <= (game["game_date"] or "") <= end]


def scheduled_games(games, team_id):
    own = [g for g in games if team_id and team_id in (g["home_team_id"], g["away_team_id"])]
    return sorted(own, key=lambda g: (g.get("game_datetime") or g.get("game_date") or "", g["game_id"]))


def opponent_names(game, team_id, teams):
    home = game["home_team_id"] == team_id
    other = game["away_team_id"] if home else game["home_team_id"]
    team = teams.get(other, {})
    return [game.get("away_team_name" if home else "home_team_name"), team.get("abbreviation"),
            team.get("location"), team.get("name"), team.get("display_name")]


def resolve_game(games, number, opponent, team_id, teams):
    """(game or None, problem or None) for the Nth scheduled game."""
    if number is None:
        return None, None
    own = scheduled_games(games, team_id)
    if number > len(own):
        return None, f"game {number} asked for, {len(own)} scheduled in this window"
    game = own[number - 1]
    names = opponent_names(game, team_id, teams)
    if opponent and not college_matches(opponent, names):
        return None, f"game {number} is against {names[0]}, sheet says {opponent!r}"
    return game, None


def load_grid(path):
    import xlrd  # imported here so the matching tests run without it

    sheet = xlrd.open_workbook(str(path)).sheet_by_name("Scoreboard")
    return [sheet.row_values(row) for row in range(sheet.nrows)]


def select_all(client, table, params):
    rows = []
    while True:
        page = client.select(table, {**params, "limit": 1000, "offset": len(rows)})
        rows.extend(page)
        if len(page) < 1000:
            return rows


def in_filter(values):
    return f"in.({','.join(str(value) for value in values)})"


def load_rosters(client, season, teams_by_code, window_end):
    """Draft selections with trades layered on top: {team code: [player]}."""
    picks = select_all(client, "draft_selections", {
        "select": "player_id,player_name,team_code,drafted_position", "season": f"eq.{season}", "order": "pick_number"})
    code_by_key = {team_key(code): code for code in teams_by_code}
    owner = {p["player_id"]: code_by_key.get(team_key(p["team_code"])) for p in picks}
    code_by_id = {team["fantasy_team_id"]: code for code, team in teams_by_code.items()}
    moves = select_all(client, "fantasy_roster_moves", {
        "select": "player_id,to_team_id,move_date", "season": f"eq.{season}", "order": "move_date,id"})
    for move in moves:
        if not move["move_date"] or move["move_date"] <= window_end:
            owner[move["player_id"]] = code_by_id.get(move["to_team_id"])
    ids = list(owner)
    if not ids:
        sys.exit(f"No draft selections saved for season {season}.")
    players = {p["player_id"]: p for p in select_all(client, "players", {
        "select": "player_id,team_id,first_name,last_name,position,height", "player_id": in_filter(ids)})}
    listings = select_all(client, "player_source_listings", {
        "select": "player_id,position,height_in", "player_id": in_filter(ids), "order": "source,source_key"})
    teams = {t["team_id"]: t for t in select_all(client, "teams", {
        "select": "team_id,abbreviation,location,name,nickname,display_name", "order": "team_id"})}
    picked = {p["player_id"]: p for p in picks}
    rosters = {code: [] for code in teams_by_code}
    for player_id, code in owner.items():
        if not code:
            continue
        profile = players.get(player_id, {})
        pick = picked.get(player_id, {})
        name = pick.get("player_name") or f"{profile.get('first_name', '')} {profile.get('last_name', '')}".strip()
        team = teams.get(profile.get("team_id"), {})
        own = [row for row in listings if row["player_id"] == player_id]
        positions = set()
        for text in [pick.get("drafted_position"), profile.get("position"), *(row["position"] for row in own)]:
            for part in re.findall(r"[A-Z]+", str(text or "").upper()):
                positions.update(letter for letter in "CFG" if (part.startswith("C") if letter == "C" else letter in part))
        if max([profile.get("height") or 0, *(row["height_in"] or 0 for row in own)]) >= 82:  # 6'10" rule
            positions.add("C")
        rosters[code].append({
            "player_id": player_id, "name": name, "team_id": profile.get("team_id"), "positions": positions,
            "college": team.get("abbreviation") or "?",
            "college_names": [team.get(key) for key in ("abbreviation", "location", "name", "nickname", "display_name")],
        })
    return rosters, teams


def parse_options(values, label):
    options = {}
    for value in values or []:
        found = re.fullmatch(r"\s*([^:=]+):([^=]+)=(.+?)\s*", value)
        if not found:
            sys.exit(f"{label} expects TEAM:KEY=VALUE, got {value!r}")
        options[(team_key(found.group(1)), normalize(found.group(2)))] = found.group(3)
    return options


def ask(prompt, labels):
    if not sys.stdin.isatty():
        return None
    print(f"\n{prompt}")
    for index, label in enumerate(labels, 1):
        print(f"  {index:>2}. {label}")
    try:
        answer = input("Number (Enter to leave unresolved): ").strip()
    except EOFError:
        return None
    return int(answer) - 1 if answer.isdigit() and 0 < int(answer) <= len(labels) else None


def build_lineups(blocks, rosters, games, teams, picks, game_picks, choose=ask):
    """Resolve every slot. Returns (lineups by team, report lines, errors, warnings)."""
    lineups, report, errors, warnings = {}, [], [], []
    for code, block in blocks.items():
        roster = rosters[code]
        lineup, chosen = {}, []
        report.append(f"\n{code}")
        for slot, row in block["slots"].items():
            where = f"{code} {slot}"
            column = COLUMNS[slot]
            lineup[f"{column}_id"] = lineup[f"{column}_game_id"] = None
            if not row["name"]:
                warnings.append(f"{where}: blank on the sheet, saved empty")
                report.append(f"  {slot:<3} (blank)")
                continue
            override = picks.get((team_key(code), normalize(row["name"])))
            if override:
                player = next((p for p in roster if str(p["player_id"]) == override), None) or match_player(roster, override, "")
            else:
                player = match_player(roster, row["name"], row["college"])
            if not player and not override:
                ordered = rank_choices(roster, row["name"])
                index = choose(f"{where}: who is {row['name']!r} ({row['college']})?",
                            [f"{p['name']} ({p['college']})" for p in ordered])
                player = ordered[index] if index is not None else None
            if not player:
                suggestion = rank_choices(roster, row["name"])[:1]
                hint = f"; closest is {suggestion[0]['name']} (--pick \"{code}:{row['name']}={suggestion[0]['name']}\")" if suggestion else ""
                errors.append(f"{where}: {row['name']!r} not matched{hint}")
                report.append(f"  {slot:<3} {row['name']:<18} -> UNRESOLVED")
                continue
            lineup[f"{column}_id"] = player["player_id"]
            chosen.append(player["player_id"])
            if slot[0] in "CFG" and player["positions"] and slot[0] not in player["positions"]:
                warnings.append(f"{where}: {player['name']} is listed as {'/'.join(sorted(player['positions']))}")

            game_text = ""
            try:
                number, opponent = parse_gm(row["gm"])
            except ValueError as error:
                number, opponent, problem, game = None, "", str(error), None
            else:
                game, problem = resolve_game(games, number, opponent, player["team_id"], teams)
            override = game_picks.get((team_key(code), normalize(slot)))
            if override:
                number = None if override.lower() == "none" else int(override)
                game, problem = resolve_game(games, number, "", player["team_id"], teams)
            if problem:
                own = scheduled_games(games, player["team_id"])
                index = choose(f"{where} {player['name']}: {problem}. Which game?", ["No specific game"] + [
                    f"{g['game_date']} vs {opponent_names(g, player['team_id'], teams)[0]}" for g in own])
                if index is None:
                    errors.append(f"{where}: {problem} (--game \"{code}:{slot}=NUMBER or none\")")
                    game_text = "  game UNRESOLVED"
                else:
                    game = own[index - 1] if index else None
            if game:
                lineup[f"{column}_game_id"] = game["game_id"]
                game_text = f"  game {game['game_date']} vs {opponent_names(game, player['team_id'], teams)[0]}"
            note = "" if name_matches(player, row["name"]) else "  (chosen)"
            report.append(f"  {slot:<3} {row['name']:<18} -> {player['name']} ({player['college']}){note}{game_text}")
        for player_id, count in Counter(chosen).items():
            if count > 1:
                errors.append(f"{code}: player {player_id} is in {count} slots")
        lineups[code] = lineup
    return lineups, report, errors, warnings


def current_window(weeks, today):
    active = [w for w in weeks if w["start_date"] <= today <= w["end_date"]]
    if len(active) != 1:
        sys.exit(f"{len(active)} scoring windows include {today}; pass --season-type and --week.")
    return active[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("file", type=Path, help="League lineup workbook (.xls)")
    parser.add_argument("--season", type=int, default=2026, help="Fantasy season (2026 = 2026-27)")
    parser.add_argument("--season-type", choices=["christmas", "regular", "playoffs"])
    parser.add_argument("--week", type=int)
    parser.add_argument("--pick", action="append", help='TEAM:SheetName=Player, e.g. "SL:Dulijovic=Djulovic"')
    parser.add_argument("--game", action="append", help='TEAM:SLOT=NUMBER or none, e.g. "SL:T1=2"')
    parser.add_argument("--apply", action="store_true", help="Write fantasy_lineups")
    args = parser.parse_args()
    if bool(args.season_type) != bool(args.week):
        sys.exit("Pass --season-type and --week together.")

    grid = load_grid(args.file)
    load_env_local()
    client = SupabaseRest(*supabase_config(), 60)
    weeks = client.select("fantasy_weeks", {"select": "season_type,week,label,start_date,end_date", "season": f"eq.{args.season}"})
    if args.week:
        window = next((w for w in weeks if w["season_type"] == args.season_type and w["week"] == args.week), None)
        if not window:
            sys.exit("That scoring window is not in fantasy_weeks.")
    else:
        window = current_window(weeks, datetime.now(ZoneInfo("America/New_York")).date().isoformat())
    teams_by_code = {t["short_code"]: t for t in client.select(
        "fantasy_teams", {"select": "fantasy_team_id,short_code", "order": "fantasy_team_id"})}
    blocks = parse_blocks(grid, list(teams_by_code))
    rosters, teams = load_rosters(client, args.season, teams_by_code, window["end_date"])
    # Query a day wider than the window, then keep games by their Eastern day.
    first, last = (date.fromisoformat(window["start_date"]) - timedelta(days=1),
                   date.fromisoformat(window["end_date"]) + timedelta(days=1))
    games = games_in_window(select_all(client, "games", {
        "select": "game_id,game_date,game_datetime,home_team_id,home_team_name,away_team_id,away_team_name,status",
        "and": f"(game_date.gte.{first},game_date.lte.{last})",
        "is_exhibition": "eq.false", "order": "game_id"}), window["start_date"], window["end_date"])

    lineups, report, errors, warnings = build_lineups(
        blocks, rosters, games, teams, parse_options(args.pick, "--pick"), parse_options(args.game, "--game"))
    for code, block in blocks.items():
        if block["number"] != teams_by_code[code]["fantasy_team_id"]:
            warnings.append(f"{code}: sheet number {block['number']}, database id {teams_by_code[code]['fantasy_team_id']}")

    print(f"{window['label']} ({window['start_date']} to {window['end_date']})")
    print("\n".join(report))

    key = {"season": f"eq.{args.season}", "season_type": f"eq.{window['season_type']}", "week": f"eq.{window['week']}"}
    saved = {row["fantasy_team_id"]: row for row in client.select("fantasy_lineups", {"select": "*", **key})}
    names = {p["player_id"]: p["name"] for roster in rosters.values() for p in roster}
    changes = []
    for code, lineup in lineups.items():
        previous = saved.get(teams_by_code[code]["fantasy_team_id"])
        for slot, column in COLUMNS.items() if previous else []:
            before = (previous[f"{column}_id"], previous[f"{column}_game_id"])
            after = (lineup[f"{column}_id"], lineup[f"{column}_game_id"])
            if before != after:
                changes.append(f"  {code} {slot}: {names.get(before[0], before[0])} (game {before[1]}) -> "
                               f"{names.get(after[0], after[0])} (game {after[1]})")
    if saved:
        print(f"\nAlready saved for this window: {len(saved)} teams. Changes:")
        print("\n".join(changes) or "  none")
    matchups = client.select("fantasy_matchups", {"select": "fantasy_team_id", **key})
    if len(matchups) < len(teams_by_code):
        warnings.append("Matchups are not set up for this window (Admin weeks page).")
    for title, lines in (("Warnings", warnings), ("Unresolved", errors)):
        if lines:
            print(f"\n{title}:")
            print("\n".join(f"  {line}" for line in lines))
    if errors:
        sys.exit("\nNothing written. Resolve the items above and run again.")
    if not args.apply:
        print("\nPreview only: nothing written. Re-run with --apply.")
        return
    # Record any lock that is already due before changing lineups, so this correction cannot erase
    # the evidence (the first tip-off of a saved lineup player) that the commissioner page locks on.
    try:
        client.request("POST", "/rest/v1/rpc/commissioner_sync_all_locks", json_body={})
    except RuntimeError as error:
        print(f"Warning: could not record due commissioner locks first ({error}). Run db/commissioner-lineups.sql.")
    client.upsert("fantasy_lineups", [
        {"season": args.season, "season_type": window["season_type"], "week": window["week"],
         "fantasy_team_id": teams_by_code[code]["fantasy_team_id"], **lineup}
        for code, lineup in lineups.items()
    ], "season,season_type,week,fantasy_team_id")
    print(f"\nSaved {len(lineups)} lineups.")


if __name__ == "__main__":
    main()
