import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from import_lineups import (  # noqa: E402
    build_lineups, games_in_window, match_player, parse_blocks, parse_gm, rank_choices, resolve_game,
)


def player(player_id, name, team_id=1, college=("BAY", "Baylor"), positions=("C", "F", "G")):
    return {"player_id": player_id, "name": name, "team_id": team_id, "college": college[0],
            "college_names": list(college), "positions": set(positions)}


def block_grid(blocks):
    """Made-up sheet: each block is (row, column, header, names, gm values by slot index)."""
    grid = [["" for _ in range(30)] for _ in range(30)]
    for top, left, header, names, gms in blocks:
        grid[top][left] = header
        grid[top + 1][left + 1:left + 5] = ["gm", "player", "", "team"]
        labels = ["C", "F", "F", "G", "G", "Total", "T1", "T2"]
        remaining = iter(enumerate(names))
        for offset, label in enumerate(labels):
            row = grid[top + 2 + offset]
            row[left] = label
            if label != "Total":
                index, name = next(remaining)
                row[left + 1] = gms.get(index, "")
                row[left + 2] = name
                row[left + 4] = "Bay"
    return grid


NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf"]
GAMES = [
    {"game_id": 20, "game_date": "2026-12-04", "game_datetime": "2026-12-05T00:00:00+00:00",
     "home_team_id": 2, "home_team_name": "Illinois Fighting Illini", "away_team_id": 1, "away_team_name": "Baylor Bears"},
    {"game_id": 10, "game_date": "2026-12-01", "game_datetime": "2026-12-02T00:00:00+00:00",
     "home_team_id": 1, "home_team_name": "Baylor Bears", "away_team_id": 3, "away_team_name": "Texas Longhorns"},
]


class ParseTest(unittest.TestCase):
    def test_blocks_are_found_wherever_the_team_moves(self):
        grid = block_grid([(15, 14, "1 B/J", NAMES, {1: 2.0}), (1, 1, "2 AS", NAMES, {})])
        blocks = parse_blocks(grid, ["AS", "BJ"])
        self.assertEqual(blocks["BJ"]["number"], 1)
        self.assertEqual(blocks["AS"]["slots"]["T1"]["name"], "Foxtrot")
        self.assertEqual(blocks["BJ"]["slots"]["F1"]["gm"], 2.0)

    def test_missing_team_is_an_error(self):
        with self.assertRaisesRegex(ValueError, "BJ"):
            parse_blocks(block_grid([(1, 1, "1 AS", NAMES, {})]), ["AS", "BJ"])

    def test_game_values(self):
        self.assertEqual(parse_gm(""), (None, ""))
        self.assertEqual(parse_gm(2.0), (2, ""))
        self.assertEqual(parse_gm("2 (Illini)"), (2, "Illini"))
        with self.assertRaises(ValueError):
            parse_gm("second")


class MatchTest(unittest.TestCase):
    def test_last_names_ignore_suffixes_and_punctuation(self):
        roster = [player(1, "Bruce Branch III"), player(2, "Thijs De Ridder"), player(3, "Trey Kaufman-Renn")]
        self.assertEqual(match_player(roster, "Branch", "")["player_id"], 1)
        self.assertEqual(match_player(roster, "De Ridder", "")["player_id"], 2)
        self.assertEqual(match_player(roster, "Kaufman Renn", "")["player_id"], 3)

    def test_shared_last_name_needs_the_college(self):
        roster = [player(1, "Terrence Brown", college=("UNC", "North Carolina")),
                  player(2, "Xzayvier Brown", college=("OU", "Oklahoma"))]
        self.assertEqual(match_player(roster, "Brown", "UNC")["player_id"], 1)
        self.assertIsNone(match_player(roster, "Brown", "???"))

    def test_close_spelling_is_suggested_but_never_accepted(self):
        roster = [player(1, "Brett Decker"), player(2, "Asim Djulovic")]
        self.assertIsNone(match_player(roster, "Dulijovic", "But"))
        self.assertEqual(rank_choices(roster, "Dulijovic")[0]["player_id"], 2)


class GameTest(unittest.TestCase):
    def test_second_scheduled_game_by_tip_time(self):
        game, problem = resolve_game(GAMES, 2, "Illini", 1, {})
        self.assertEqual((game["game_id"], problem), (20, None))

    def test_window_uses_the_eastern_day_of_the_tip(self):
        late = {"game_id": 1, "game_date": "2026-12-07", "game_datetime": "2026-12-07T00:00:00+00:00"}
        early = {"game_id": 2, "game_date": "2026-11-30", "game_datetime": "2026-11-30T01:00:00+00:00"}
        kept = games_in_window([late, early], "2026-11-30", "2026-12-06")
        self.assertEqual([(g["game_id"], g["game_date"]) for g in kept], [(1, "2026-12-06")])

    def test_blank_stores_no_game(self):
        self.assertEqual(resolve_game(GAMES, None, "", 1, {}), (None, None))

    def test_wrong_opponent_or_missing_game_needs_a_choice(self):
        self.assertIsNotNone(resolve_game(GAMES, 2, "Texas", 1, {})[1])
        self.assertIsNotNone(resolve_game(GAMES, 3, "", 1, {})[1])


class BuildTest(unittest.TestCase):
    def setUp(self):
        self.blocks = parse_blocks(block_grid([(1, 1, "1 AS", NAMES, {1: "2 (Illini)"})]), ["AS"])
        self.roster = {"AS": [player(index + 1, f"Pat {name}") for index, name in enumerate(NAMES)]}

    def build(self, picks=None):
        return build_lineups(self.blocks, self.roster, GAMES, {}, picks or {}, {}, choose=lambda *_: None)

    def test_complete_lineup(self):
        lineups, _, errors, _ = self.build()
        self.assertEqual(errors, [])
        self.assertEqual(lineups["AS"]["forward1_game_id"], 20)
        self.assertIsNone(lineups["AS"]["center_game_id"])
        self.assertEqual(lineups["AS"]["t2_id"], 7)

    def test_unmatched_name_blocks_until_picked(self):
        self.blocks["AS"]["slots"]["C"]["name"] = "Alfa"
        self.assertTrue(self.build()[2])
        lineups, _, errors, _ = self.build({("as", "alfa"): "Alpha"})
        self.assertEqual((errors, lineups["AS"]["center_id"]), ([], 1))

    def test_duplicate_player_is_blocked(self):
        self.blocks["AS"]["slots"]["T2"]["name"] = "Alpha"
        self.assertTrue(self.build()[2])


if __name__ == "__main__":
    unittest.main()
