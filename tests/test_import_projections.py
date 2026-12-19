import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from import_projections import parse_csv  # noqa: E402

NOW = datetime(2026, 12, 19, 15, 0, tzinfo=timezone.utc)
HEADER = "player_id,game_id,projected_pts,model_version,run_at\n"


class ParseProjectionsTest(unittest.TestCase):
    def test_valid_rows(self):
        rows, errors = parse_csv(HEADER + "101,9001,17.26,v3,2026-12-19T12:00:00Z\n102,9001,8,v3,2026-12-19T12:00:00Z\n", NOW)
        self.assertEqual(errors, [])
        self.assertEqual(rows[0], {"player_id": 101, "game_id": 9001, "projected_pts": 17.3, "model_version": "v3", "run_at": "2026-12-19T12:00:00+00:00"})
        self.assertEqual(rows[1]["projected_pts"], 8.0)

    def test_blank_run_at_uses_the_import_time_and_naive_times_are_utc(self):
        rows, _ = parse_csv(HEADER + "101,9001,10,v3,\n102,9001,10,v3,2026-12-19 08:00:00\n", NOW)
        self.assertEqual(rows[0]["run_at"], "2026-12-19T15:00:00+00:00")
        self.assertEqual(rows[1]["run_at"], "2026-12-19T08:00:00+00:00")

    def test_missing_columns_and_empty_files_are_refused(self):
        self.assertIn("Missing column", parse_csv("player_id,game_id\n1,2\n", NOW)[1][0])
        self.assertEqual(parse_csv(HEADER, NOW)[1], ["The file has no data rows."])

    def test_bad_values_are_reported_by_row_and_nothing_is_kept_silently(self):
        text = HEADER + "x,9001,10,v3,\n101,9001,-1,v3,\n101,9001,10,,\n101,9001,150,v3,\n0,9001,10,v3,\n"
        rows, errors = parse_csv(text, NOW)
        self.assertEqual(rows, [])
        self.assertEqual([e.split(":")[0] for e in errors], ["Row 2", "Row 3", "Row 4", "Row 5", "Row 6"])

    def test_duplicates_in_one_file_are_errors(self):
        rows, errors = parse_csv(HEADER + "101,9001,10,v3,\n101,9001,11,v3,\n", NOW)
        self.assertEqual(len(rows), 1)
        self.assertIn("duplicate", errors[0])

    def test_bom_and_spaces_are_tolerated(self):
        rows, errors = parse_csv("\ufeff" + " player_id , game_id ,projected_pts,model_version\n 101 , 9001 , 12.5 , v3 \n", NOW)
        self.assertEqual(errors, [])
        self.assertEqual(rows[0]["projected_pts"], 12.5)


if __name__ == "__main__":
    unittest.main()
