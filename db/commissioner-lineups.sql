-- Commissioner lineup page: permanent per-window lock and a transactional lineup save.
-- Run in the Supabase SQL editor (safe to re-run; it replaces the earlier save function). Not applied automatically.

CREATE TABLE IF NOT EXISTS fantasy_window_locks (
  season INTEGER NOT NULL,
  season_type TEXT NOT NULL,
  week INTEGER NOT NULL,
  locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL DEFAULT 'manual',          -- manual or tip-off
  PRIMARY KEY (season, season_type, week)
);
ALTER TABLE fantasy_window_locks ENABLE ROW LEVEL SECURITY;  -- no policies: service role only

-- Earliest known tip-off among every player in the window's SAVED lineups. A slot with a chosen game
-- uses that game (only if it is inside the window and involves the player's college, as the page does: otherwise it is a stale pick that
-- the commissioner must fix, not a lock trigger); a blank slot uses the earliest known tip of the player's college team inside the
-- window (Eastern days). Postponed/cancelled games and games with no tip time are ignored.
CREATE OR REPLACE FUNCTION commissioner_window_cutoff(p_season INTEGER, p_season_type TEXT, p_week INTEGER)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SET search_path = public AS $$
  WITH w AS (
    SELECT start_date, end_date FROM fantasy_weeks WHERE season = p_season AND season_type = p_season_type AND week = p_week
  ), slots AS (
    SELECT s.player_id, s.game_id
    FROM fantasy_lineups l
    CROSS JOIN LATERAL (VALUES
      (l.center_id, l.center_game_id), (l.forward1_id, l.forward1_game_id), (l.forward2_id, l.forward2_game_id),
      (l.guard1_id, l.guard1_game_id), (l.guard2_id, l.guard2_game_id), (l.t1_id, l.t1_game_id), (l.t2_id, l.t2_game_id)
    ) AS s(player_id, game_id)
    WHERE l.season = p_season AND l.season_type = p_season_type AND l.week = p_week AND s.player_id IS NOT NULL
  ), tips AS (
    SELECT g.game_datetime AS tip
    FROM slots s
    JOIN w ON TRUE
    JOIN players p ON p.player_id = s.player_id
    JOIN games g ON g.game_id = s.game_id AND (g.home_team_id = p.team_id OR g.away_team_id = p.team_id)
    WHERE s.game_id IS NOT NULL AND NOT COALESCE(g.is_exhibition, FALSE) AND g.game_datetime IS NOT NULL
      AND COALESCE(g.status, '') !~* 'postpone|cancel'
      AND (g.game_datetime AT TIME ZONE 'America/New_York')::DATE BETWEEN w.start_date AND w.end_date
    UNION ALL
    SELECT g.game_datetime
    FROM slots s
    JOIN players p ON p.player_id = s.player_id
    JOIN w ON TRUE
    JOIN games g ON g.home_team_id = p.team_id OR g.away_team_id = p.team_id
    WHERE s.game_id IS NULL AND NOT COALESCE(g.is_exhibition, FALSE) AND g.game_datetime IS NOT NULL
      AND COALESCE(g.status, '') !~* 'postpone|cancel'
      AND (g.game_datetime AT TIME ZONE 'America/New_York')::DATE BETWEEN w.start_date AND w.end_date
  )
  SELECT MIN(tip) FROM tips
$$;

-- Locks a window (manual button). Safe to call twice.
CREATE OR REPLACE FUNCTION commissioner_lock_window(p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('window:' || p_season || ':' || p_season_type || ':' || p_week));
  INSERT INTO fantasy_window_locks (season, season_type, week, reason)
  VALUES (p_season, p_season_type, p_week, COALESCE(p_reason, 'manual'))
  ON CONFLICT DO NOTHING;
END $$;

-- True when the window is locked. Persists an automatic tip-off lock the first time the first
-- tip-off (from saved lineups only) has passed, so it survives later schedule changes.
-- Called on every page load and inside every save. A window with no saved lineups never auto-locks.
CREATE OR REPLACE FUNCTION commissioner_sync_lock(p_season INTEGER, p_season_type TEXT, p_week INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cutoff TIMESTAMPTZ;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('window:' || p_season || ':' || p_season_type || ':' || p_week));
  IF EXISTS (SELECT 1 FROM fantasy_window_locks WHERE season = p_season AND season_type = p_season_type AND week = p_week) THEN
    RETURN TRUE;
  END IF;
  cutoff := commissioner_window_cutoff(p_season, p_season_type, p_week);
  IF cutoff IS NOT NULL AND clock_timestamp() >= cutoff THEN
    INSERT INTO fantasy_window_locks (season, season_type, week, reason) VALUES (p_season, p_season_type, p_week, 'tip-off')
    ON CONFLICT DO NOTHING;
    RETURN TRUE;
  END IF;
  RETURN FALSE;
END $$;

-- Records every due automatic lock (all windows that have saved lineups). Run on a schedule so a lock
-- is stored when its first tip-off passes, even if nobody opens the page and a later correction
-- would otherwise erase the evidence. Returns how many locks it created.
CREATE OR REPLACE FUNCTION commissioner_sync_all_locks()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  w RECORD;
  created INTEGER := 0;
  was_locked BOOLEAN;
BEGIN
  FOR w IN SELECT DISTINCT season, season_type, week FROM fantasy_lineups LOOP
    was_locked := EXISTS (SELECT 1 FROM fantasy_window_locks l WHERE l.season = w.season AND l.season_type = w.season_type AND l.week = w.week);
    IF NOT was_locked AND commissioner_sync_lock(w.season, w.season_type, w.week) THEN
      created := created + 1;
    END IF;
  END LOOP;
  RETURN created;
END $$;

-- Saves one team's lineup unless the window is locked, serialized per window with the functions
-- above. The lock decision uses saved lineups only, under the window lock and the real clock. Values
-- in the submitted lineup never create a lock, but a due lock from already-saved lineups is recorded
-- even when the save itself is then refused (locked results are not rolled back). p_expected_version is the created_at the form was loaded
-- with (NULL = no lineup saved yet); a mismatch is a conflict.
DROP FUNCTION IF EXISTS commissioner_save_lineup(INTEGER, TEXT, INTEGER, INTEGER, JSONB, TEXT, TIMESTAMPTZ);
CREATE OR REPLACE FUNCTION commissioner_save_lineup(
  p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_team INTEGER,
  p_lineup JSONB, p_expected_version TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_version TIMESTAMPTZ;
  saved_version TIMESTAMPTZ;
BEGIN
  IF commissioner_sync_lock(p_season, p_season_type, p_week) THEN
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
    (p_lineup->>'t2_id')::INTEGER, (p_lineup->>'t2_game_id')::INTEGER, clock_timestamp()
  )
  ON CONFLICT (season, season_type, week, fantasy_team_id) DO UPDATE SET
    center_id = EXCLUDED.center_id, center_game_id = EXCLUDED.center_game_id,
    forward1_id = EXCLUDED.forward1_id, forward1_game_id = EXCLUDED.forward1_game_id,
    forward2_id = EXCLUDED.forward2_id, forward2_game_id = EXCLUDED.forward2_game_id,
    guard1_id = EXCLUDED.guard1_id, guard1_game_id = EXCLUDED.guard1_game_id,
    guard2_id = EXCLUDED.guard2_id, guard2_game_id = EXCLUDED.guard2_game_id,
    t1_id = EXCLUDED.t1_id, t1_game_id = EXCLUDED.t1_game_id,
    t2_id = EXCLUDED.t2_id, t2_game_id = EXCLUDED.t2_game_id,
    created_at = clock_timestamp()
  RETURNING created_at INTO saved_version;
  RETURN jsonb_build_object('ok', true, 'version', saved_version);
END $$;

REVOKE ALL ON FUNCTION commissioner_window_cutoff(INTEGER, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION commissioner_lock_window(INTEGER, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION commissioner_sync_lock(INTEGER, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION commissioner_sync_all_locks() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION commissioner_save_lineup(INTEGER, TEXT, INTEGER, INTEGER, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION commissioner_window_cutoff(INTEGER, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION commissioner_lock_window(INTEGER, TEXT, INTEGER, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION commissioner_sync_lock(INTEGER, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION commissioner_sync_all_locks() TO service_role;
GRANT EXECUTE ON FUNCTION commissioner_save_lineup(INTEGER, TEXT, INTEGER, INTEGER, JSONB, TEXT) TO service_role;

-- OPTIONAL but recommended: record due locks every 5 minutes without anyone opening the page.
-- First enable the extension (Supabase dashboard > Database > Extensions > pg_cron), then run:
--   SELECT cron.schedule('commissioner-sync-locks', '*/5 * * * *', 'SELECT commissioner_sync_all_locks()');
-- To remove it later:  SELECT cron.unschedule('commissioner-sync-locks');
