CREATE TABLE IF NOT EXISTS fantasy_lineup_proposals (
  season INTEGER NOT NULL,
  season_type TEXT NOT NULL,
  week INTEGER NOT NULL,
  member_name TEXT NOT NULL CHECK (member_name IN ('Andrew', 'Sam')),
  center_id INTEGER REFERENCES players(player_id),
  center_game_id INTEGER REFERENCES games(game_id),
  forward1_id INTEGER REFERENCES players(player_id),
  forward1_game_id INTEGER REFERENCES games(game_id),
  forward2_id INTEGER REFERENCES players(player_id),
  forward2_game_id INTEGER REFERENCES games(game_id),
  guard1_id INTEGER REFERENCES players(player_id),
  guard1_game_id INTEGER REFERENCES games(game_id),
  guard2_id INTEGER REFERENCES players(player_id),
  guard2_game_id INTEGER REFERENCES games(game_id),
  t1_id INTEGER REFERENCES players(player_id),
  t1_game_id INTEGER REFERENCES games(game_id),
  t2_id INTEGER REFERENCES players(player_id),
  t2_game_id INTEGER REFERENCES games(game_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (season, season_type, week, member_name)
);

ALTER TABLE fantasy_lineup_proposals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fantasy_lineup_proposals_server_only ON fantasy_lineup_proposals;
CREATE POLICY fantasy_lineup_proposals_server_only ON fantasy_lineup_proposals
  FOR ALL TO service_role USING (true) WITH CHECK (true);
GRANT ALL ON fantasy_lineup_proposals TO service_role;



