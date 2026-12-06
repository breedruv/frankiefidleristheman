-- Commissioner lineup page: permanent per-window lock and a transactional lineup save.
-- Run once in the Supabase SQL editor. Not applied automatically.

CREATE TABLE IF NOT EXISTS fantasy_window_locks (
  season INTEGER NOT NULL,
  season_type TEXT NOT NULL,
  week INTEGER NOT NULL,
  locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL DEFAULT 'manual',          -- manual or tip-off
  PRIMARY KEY (season, season_type, week)
);
ALTER TABLE fantasy_window_locks ENABLE ROW LEVEL SECURITY;  -- no policies: service role only

-- Locks a window (manual button or an observed tip-off). Safe to call twice.
CREATE OR REPLACE FUNCTION commissioner_lock_window(p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('window:' || p_season || ':' || p_season_type || ':' || p_week));
  INSERT INTO fantasy_window_locks (season, season_type, week, reason)
  VALUES (p_season, p_season_type, p_week, COALESCE(p_reason, 'manual'))
  ON CONFLICT DO NOTHING;
END $$;

-- Saves one team's lineup unless the window is locked. Serialized per window with the lock
-- function above. p_cutoff is the first tip-off computed by the app (including this lineup);
-- if it has already passed the window is locked here and the save is refused.
-- p_expected_version is the created_at the form was loaded with (NULL = no lineup saved yet).
CREATE OR REPLACE FUNCTION commissioner_save_lineup(
  p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_team INTEGER,
  p_lineup JSONB, p_expected_version TEXT, p_cutoff TIMESTAMPTZ
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_version TIMESTAMPTZ;
  saved_version TIMESTAMPTZ;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('window:' || p_season || ':' || p_season_type || ':' || p_week));
  IF EXISTS (SELECT 1 FROM fantasy_window_locks WHERE season = p_season AND season_type = p_season_type AND week = p_week) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'locked');
  END IF;
  IF p_cutoff IS NOT NULL AND NOW() >= p_cutoff THEN
    INSERT INTO fantasy_window_locks (season, season_type, week, reason) VALUES (p_season, p_season_type, p_week, 'tip-off')
    ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('ok', false, 'error', 'locked');
  END IF;
  SELECT created_at INTO current_version FROM fantasy_lineups
  WHERE season = p_season AND season_type = p_season_type AND week = p_week AND fantasy_team_id = p_team;
  IF (current_version IS NULL) <> (p_expected_version IS NULL)
     OR (current_version IS NOT NULL AND current_version <> p_expected_version::TIMESTAMPTZ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'conflict');
  END IF;
  INSERT INTO fantasy_lineups (
    season, season_type, week, fantasy_team_id,
    center_id, center_game_id, forward1_id, forward1_game_id, forward2_id, forward2_game_id,
    guard1_id, guard1_game_id, guard2_id, guard2_game_id, t1_id, t1_game_id, t2_id, t2_game_id, created_at
  ) VALUES (
    p_season, p_season_type, p_week, p_team,
    (p_lineup->>'center_id')::INTEGER, (p_lineup->>'center_game_id')::INTEGER,
    (p_lineup->>'forward1_id')::INTEGER, (p_lineup->>'forward1_game_id')::INTEGER,
    (p_lineup->>'forward2_id')::INTEGER, (p_lineup->>'forward2_game_id')::INTEGER,
    (p_lineup->>'guard1_id')::INTEGER, (p_lineup->>'guard1_game_id')::INTEGER,
    (p_lineup->>'guard2_id')::INTEGER, (p_lineup->>'guard2_game_id')::INTEGER,
    (p_lineup->>'t1_id')::INTEGER, (p_lineup->>'t1_game_id')::INTEGER,
    (p_lineup->>'t2_id')::INTEGER, (p_lineup->>'t2_game_id')::INTEGER, NOW()
  )
  ON CONFLICT (season, season_type, week, fantasy_team_id) DO UPDATE SET
    center_id = EXCLUDED.center_id, center_game_id = EXCLUDED.center_game_id,
    forward1_id = EXCLUDED.forward1_id, forward1_game_id = EXCLUDED.forward1_game_id,
    forward2_id = EXCLUDED.forward2_id, forward2_game_id = EXCLUDED.forward2_game_id,
    guard1_id = EXCLUDED.guard1_id, guard1_game_id = EXCLUDED.guard1_game_id,
    guard2_id = EXCLUDED.guard2_id, guard2_game_id = EXCLUDED.guard2_game_id,
    t1_id = EXCLUDED.t1_id, t1_game_id = EXCLUDED.t1_game_id,
    t2_id = EXCLUDED.t2_id, t2_game_id = EXCLUDED.t2_game_id,
    created_at = NOW()
  RETURNING created_at INTO saved_version;
  RETURN jsonb_build_object('ok', true, 'version', saved_version);
END $$;

REVOKE ALL ON FUNCTION commissioner_lock_window(INTEGER, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION commissioner_save_lineup(INTEGER, TEXT, INTEGER, INTEGER, JSONB, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION commissioner_lock_window(INTEGER, TEXT, INTEGER, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION commissioner_save_lineup(INTEGER, TEXT, INTEGER, INTEGER, JSONB, TEXT, TIMESTAMPTZ) TO service_role;
