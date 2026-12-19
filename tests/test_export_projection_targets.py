import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from export_projection_targets import build_targets  # noqa: E402

PLAYERS = [{"player_id": 1, "first_name": "Al", "last_name": "Early", "team_id": 10}, {"player_id": 2, "first_name": "Bo", "last_name": "NoTeam", "team_id": None}]
SELECTIONS = [{"player_id": 1, "team_code": "AS"}, {"player_id": 2, "team_code": "BJ"}]


def game(game_id, home, away, **extra):
    return {"game_id": game_id, "game_datetime": f"2026-12-2{game_id % 10}T23:00:00Z", "status": "Scheduled", "is_exhibition": False,
            "home_team_id": home, "home_team_name": f"H{home}", "away_team_id": away, "away_team_name": f"A{away}", **extra}


class TargetsTest(unittest.TestCase):
    def test_one_row_per_player_and_game_with_side_and_opponent(self):
        rows = build_targets(SELECTIONS, PLAYERS, [game(1, 10, 20), game(2, 30, 10)])
        self.assertEqual([(r["game_id"], r["home_away"], r["opponent_id"], r["opponent_name"]) for r in rows],
                         [(1, "Home", 20, "A20"), (2, "Away", 30, "H30")])
        self.assertEqual(rows[0]["fantasy_team"], "AS")

    def test_postponed_cancelled_and_exhibition_games_are_left_out(self):
        games = [game(1, 10, 20, status="Postponed"), game(2, 10, 20, status="Canceled"), game(3, 10, 20, is_exhibition=True), game(4, 10, 20)]
        self.assertEqual([r["game_id"] for r in build_targets(SELECTIONS, PLAYERS, games)], [4])

    def test_players_without_a_college_team_are_skipped(self):
        self.assertEqual(build_targets([SELECTIONS[1]], PLAYERS, [game(1, 10, 20)]), [])


if __name__ == "__main__":
    unittest.main()
