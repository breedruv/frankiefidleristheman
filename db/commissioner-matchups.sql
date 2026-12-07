-- Commissioner page: replace one scoring window's matchups in one transaction.
-- Needs db/commissioner-lineups.sql first (commissioner_sync_lock). Run in the Supabase SQL editor; safe to re-run.
--
-- p_pairs: [[team, opponent], ...], one entry per matchup (the function writes both directions).
-- Unpaired teams simply get no row. p_expected: the window's rows as the page loaded them,
-- [[team, opponent], ...] ordered by team (both directions; [] when none were saved). A mismatch is a
-- conflict, so two people editing at once never silently overwrite each other.
-- A team twice or a team against itself breaks the primary key and the whole save rolls back.
CREATE OR REPLACE FUNCTION commissioner_save_matchups(
  p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_pairs JSONB, p_expected JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_rows JSONB;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM fantasy_weeks WHERE season = p_season AND season_type = p_season_type AND week = p_week) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unknown');
  END IF;
  -- Takes the per-window lock for the rest of this transaction and records a due tip-off lock.
  IF commissioner_sync_lock(p_season, p_season_type, p_week) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'locked');
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_array(fantasy_team_id, opponent_fantasy_team_id) ORDER BY fantasy_team_id), '[]'::JSONB)
    INTO current_rows
    FROM fantasy_matchups WHERE season = p_season AND season_type = p_season_type AND week = p_week;
  IF current_rows <> COALESCE(p_expected, '[]'::JSONB) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'conflict');
  END IF;
  DELETE FROM fantasy_matchups WHERE season = p_season AND season_type = p_season_type AND week = p_week;
  INSERT INTO fantasy_matchups (season, season_type, week, fantasy_team_id, opponent_fantasy_team_id)
  SELECT p_season, p_season_type, p_week, (x->>0)::INTEGER, (x->>1)::INTEGER FROM jsonb_array_elements(COALESCE(p_pairs, '[]'::JSONB)) AS x
  UNION ALL
  SELECT p_season, p_season_type, p_week, (x->>1)::INTEGER, (x->>0)::INTEGER FROM jsonb_array_elements(COALESCE(p_pairs, '[]'::JSONB)) AS x;
  RETURN jsonb_build_object('ok', true);
END $$;

REVOKE ALL ON FUNCTION commissioner_save_matchups(INTEGER, TEXT, INTEGER, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION commissioner_save_matchups(INTEGER, TEXT, INTEGER, JSONB, JSONB) TO service_role;
