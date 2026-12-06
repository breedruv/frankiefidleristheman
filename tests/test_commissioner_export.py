"""Contract check between the actual JavaScript export and Python importer.

This checks values/offsets/game IDs. It does not establish that Excel accepts
browser HTML over existing merged cells; the real workbook round trip is manual.
"""
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))
from import_lineups import build_lineups, parse_blocks  # noqa: E402


class CommissionerExportTest(unittest.TestCase):
    def test_all_eight_exported_teams_round_trip_to_the_same_players_and_games(self):
        codes = ["AS", "BJ", "SL", "MB", "John B", "DD", "Len", "Brandon"]
        labels = ["C", "F", "F", "G", "G", "T1", "T2"]
        teams = []
        rosters = {}
        expected = {}
        columns = ["center", "forward1", "forward2", "guard1", "guard2", "t1", "t2"]
        for number, code in enumerate(codes, 1):
            players = []
            slots = []
            expected[code] = {}
            for index, (label, column) in enumerate(zip(labels, columns)):
                player_id = number * 100 + index + 1
                name = f"Team{number} Player{index + 1}"
                players.append({"player_id": player_id, "name": name, "team_id": number,
                                "college": f"UNI{number}", "college_names": [f"UNI{number}"],
                                "positions": {"C", "F", "G"}})
                # Blank is distinct from explicit game 1. Exercise both and game 2.
                gm = ["", 1, 2, "", 2, 1, ""][index]
                slots.append({"player": name, "college": f"UNI{number}", "gm": gm})
                expected[code][f"{column}_id"] = player_id
                expected[code][f"{column}_game_id"] = None if gm == "" else number * 1000 + gm
            rosters[code] = players
            teams.append({"number": number, "code": code, "slots": slots})

        script = """
import { buildGrid, toTsv } from './lib/lineupGrid.mjs';
let input = '';
for await (const chunk of process.stdin) input += chunk;
process.stdout.write(JSON.stringify(toTsv(buildGrid(JSON.parse(input)))));
"""
        result = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT,
                                input=json.dumps(teams), text=True, encoding="utf-8",
                                capture_output=True, timeout=15, check=True)
        exported = [line.split("\t") for line in json.loads(result.stdout).split("\n")]
        self.assertEqual(len(exported), 21)
        self.assertTrue(all(len(row) == 26 for row in exported))
        # Paste at B31: 30 preceding rows and column A remain outside the export.
        sheet = [[""] * 28 for _ in range(51)]
        for row, values in enumerate(exported, 30):
            sheet[row][1:27] = values
        blocks = parse_blocks(sheet, codes)
        games = []
        for number in range(1, 9):
            for gm, day in [(1, "2026-12-01"), (2, "2026-12-04")]:
                games.append({"game_id": number * 1000 + gm, "game_date": day,
                              "game_datetime": f"{day}T23:00:00+00:00", "home_team_id": number,
                              "away_team_id": 99, "home_team_name": f"UNI{number}",
                              "away_team_name": "Opponent"})
        lineups, _, errors, _ = build_lineups(blocks, rosters, games, {}, {}, {}, choose=lambda *_: None)
        self.assertEqual(errors, [])
        self.assertEqual(lineups, expected)
        self.assertEqual([blocks[code]["number"] for code in codes], list(range(1, 9)))


if __name__ == "__main__":
    unittest.main()
