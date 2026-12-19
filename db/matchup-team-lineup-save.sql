-- Team-lineup save for the /matchup page that obeys the /commissioner lock (tasks/commissioner-lock-matchup.md).
-- Run in the Supabase SQL editor after db/commissioner-lineups.sql (safe to re-run). NOT applied automatically.
--
-- Before this, /matchup wrote fantasy_lineups directly and ignored fantasy_window_locks. This function takes the same
-- per-window advisory lock as the commissioner functions, refuses a locked window (manual lock, or an automatic
-- tip-off lock that is due), and otherwise saves the lineup and stamps created_at, the version /commissioner uses to
-- detect a stale form. Last write wins (the Matchup page has no expected version). The 1:00 PM ET start-date lock is
-- still checked by the page before calling this.
CREATE OR REPLACE FUNCTION matchup_save_team_lineup(
  p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_team INTEGER, p_lineup JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  saved_version TIMESTAMPTZ;
  ids INTEGER[];
BEGIN
  ids := ARRAY[
    (p_lineup->>'center_id')::INTEGER, (p_lineup->>'forward1_id')::INTEGER, (p_lineup->>'forward2_id')::INTEGER,
    (p_lineup->>'guard1_id')::INTEGER, (p_lineup->>'guard2_id')::INTEGER, (p_lineup->>'t1_id')::INTEGER, (p_lineup->>'t2_id')::INTEGER
  ];
  IF array_position(ids, NULL) IS NOT NULL OR (SELECT COUNT(DISTINCT x) FROM unnest(ids) AS x) <> 7 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid');
  END IF;
  IF commissioner_sync_lock(p_season, p_season_type, p_week) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'locked');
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

REVOKE ALL ON FUNCTION matchup_save_team_lineup(INTEGER, TEXT, INTEGER, INTEGER, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION matchup_save_team_lineup(INTEGER, TEXT, INTEGER, INTEGER, JSONB) TO service_role;
