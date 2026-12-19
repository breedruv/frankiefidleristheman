-- Player points projections per game (tasks/projections-matchup.md). Run in the Supabase SQL editor; safe to run again.
-- Advisory only: projections never count toward scoring, standings or lineups. Every model run is kept
-- (one row per player, game, model version and run time) so accuracy can be checked later.
CREATE TABLE IF NOT EXISTS player_projections (
  player_id INTEGER NOT NULL REFERENCES players(player_id),
  game_id INTEGER NOT NULL REFERENCES games(game_id),
  projected_pts NUMERIC(5, 1) NOT NULL CHECK (projected_pts >= 0 AND projected_pts <= 100),
  model_version TEXT NOT NULL CHECK (char_length(model_version) BETWEEN 1 AND 40),
  run_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (player_id, game_id, model_version, run_at)
);

CREATE INDEX IF NOT EXISTS player_projections_latest ON player_projections (game_id, player_id, run_at DESC);

ALTER TABLE player_projections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS player_projections_server_only ON player_projections;
CREATE POLICY player_projections_server_only ON player_projections
  FOR ALL TO service_role USING (true) WITH CHECK (true);
GRANT ALL ON player_projections TO service_role;
REVOKE ALL ON player_projections FROM anon, authenticated;
