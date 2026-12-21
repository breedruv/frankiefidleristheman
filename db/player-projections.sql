-- ML point projections per player per game (tasks/projections-matchup.md). Run in the Supabase SQL editor; safe to run again.
-- Advisory only: never used for scoring, standings or lineups. Every upload is kept; the view picks the latest.
-- Filled overnight from the 24/7 PC by scripts/import-projections.js (service role). Server only, like the other tables
-- the app reads through the service-role client.
CREATE TABLE IF NOT EXISTS player_projections (
  player_id INTEGER NOT NULL,            -- ESPN player id (players.player_id)
  game_id INTEGER NOT NULL,              -- ESPN game id (games.game_id); no foreign key: the model can see a game first
  game_date DATE NOT NULL,               -- Eastern calendar day of the tip
  season INTEGER NOT NULL,               -- fantasy season (2026), not ESPN's 2027
  projected_pts NUMERIC(5,1) NOT NULL CHECK (projected_pts >= 0 AND projected_pts <= 100), -- expected points, including the chance he sits
  low_pts NUMERIC(5,1),                  -- 10th percentile
  high_pts NUMERIC(5,1),                 -- 90th percentile
  chance_plays NUMERIC(4,3),             -- 0 to 1
  if_plays_pts NUMERIC(5,1),             -- expected points if he plays
  model_version TEXT NOT NULL CHECK (char_length(model_version) BETWEEN 1 AND 40),
  run_at TIMESTAMPTZ NOT NULL,           -- when the model wrote the file; re-importing the same file does not duplicate
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, game_id, model_version, run_at)
);
CREATE INDEX IF NOT EXISTS player_projections_date_player ON player_projections (game_date, player_id);

CREATE OR REPLACE VIEW player_projections_latest WITH (security_invoker = true) AS
SELECT DISTINCT ON (player_id, game_id) *
FROM player_projections
ORDER BY player_id, game_id, run_at DESC, model_version;

ALTER TABLE player_projections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS player_projections_server_only ON player_projections;
CREATE POLICY player_projections_server_only ON player_projections
  FOR ALL TO service_role USING (true) WITH CHECK (true);
GRANT ALL ON player_projections TO service_role;
GRANT SELECT ON player_projections_latest TO service_role;
REVOKE ALL ON player_projections FROM anon, authenticated;
REVOKE ALL ON player_projections_latest FROM anon, authenticated;

-- Rollback: DROP VIEW player_projections_latest; DROP TABLE player_projections;
