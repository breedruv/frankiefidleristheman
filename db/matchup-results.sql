-- Matchup results, freezing and member overrides (slice A of tasks/matchup-results.md).
-- Needs db/live-scoring.sql (fantasy_default_game) and db/commissioner-lineups.sql (window advisory lock key).
-- Run in the Supabase SQL editor; safe to re-run. Then enable pg_cron and schedule the recorder (end of file).
--
-- League rules (AGENTS.md): the weekly score is the starting five only; T1 breaks a starter tie, T2 a T1 tie;
-- a tie through T2 needs review. OW goes to every team tied for the top starting five. A window freezes at
-- 6:00 AM ET the day after its end date; nothing after that counts. Missing data at the freeze means review.

CREATE TABLE IF NOT EXISTS fantasy_result_windows (
  season INTEGER NOT NULL,
  season_type TEXT NOT NULL,
  week INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('live', 'needs_confirmation', 'frozen')),
  freeze_at TIMESTAMPTZ NOT NULL,
  last_captured_at TIMESTAMPTZ,
  frozen_at TIMESTAMPTZ,
  frozen_by TEXT,                       -- 'schedule' or the member who confirmed
  late BOOLEAN NOT NULL DEFAULT FALSE,  -- the recorder missed the 6 AM run, so a member must confirm the scores
  snapshot TEXT,                        -- fantasy_results_token of the stored rows; a confirmation must name it
  PRIMARY KEY (season, season_type, week)
);

-- One row per configured team per window. slots keeps the lineup used (saved player and game ids) so a later edit is detectable.
CREATE TABLE IF NOT EXISTS fantasy_team_window_scores (
  season INTEGER NOT NULL,
  season_type TEXT NOT NULL,
  week INTEGER NOT NULL,
  fantasy_team_id INTEGER NOT NULL REFERENCES fantasy_teams(fantasy_team_id),
  starter_points INTEGER NOT NULL,
  t1_points INTEGER NOT NULL,
  t2_points INTEGER NOT NULL,
  starters_state TEXT NOT NULL CHECK (starters_state IN ('final', 'waiting', 'review')),
  t1_state TEXT NOT NULL CHECK (t1_state IN ('final', 'waiting', 'review')),
  t2_state TEXT NOT NULL CHECK (t2_state IN ('final', 'waiting', 'review')),
  overall_win BOOLEAN,                  -- NULL until every team's starting five is final
  slots JSONB NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (season, season_type, week, fantasy_team_id)
);

-- One row per matchup, lower team id first. The recorder writes only the computed columns; overrides are members' alone.
-- version comes from a sequence: it changes whenever either team's scores or lineup inputs, the computed result, review
-- state, change flag or override changes,
-- and a deleted and re-created pair never gets an old number back, so a stale override form is always refused.
CREATE SEQUENCE IF NOT EXISTS fantasy_matchup_results_version_seq;
CREATE TABLE IF NOT EXISTS fantasy_matchup_results (
  season INTEGER NOT NULL,
  season_type TEXT NOT NULL,
  week INTEGER NOT NULL,
  team_a INTEGER NOT NULL REFERENCES fantasy_teams(fantasy_team_id),
  team_b INTEGER NOT NULL REFERENCES fantasy_teams(fantasy_team_id),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'decided', 'review')),
  waiting_for TEXT CHECK (waiting_for IN ('starters', 't1', 't2')),
  winner INTEGER,
  decided_by TEXT CHECK (decided_by IN ('starters', 't1', 't2')),
  review_reason TEXT,
  override_winner INTEGER,
  override_by TEXT,
  override_at TIMESTAMPTZ,
  inputs_changed BOOLEAN NOT NULL DEFAULT FALSE,
  inputs_hash TEXT,                     -- md5 of both teams' points, states and slots as last captured
  version BIGINT NOT NULL DEFAULT nextval('fantasy_matchup_results_version_seq'),
  captured_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (season, season_type, week, team_a, team_b),
  CHECK (team_a < team_b),
  CHECK (winner IS NULL OR winner IN (team_a, team_b)),
  CHECK (override_winner IS NULL OR override_winner IN (team_a, team_b))
);

CREATE TABLE IF NOT EXISTS fantasy_results_runs (
  id BIGSERIAL PRIMARY KEY,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  captured INTEGER NOT NULL DEFAULT 0,
  frozen INTEGER NOT NULL DEFAULT 0,
  needs_confirmation INTEGER NOT NULL DEFAULT 0,
  errors JSONB NOT NULL DEFAULT '[]'
);

ALTER TABLE fantasy_matchup_results ADD COLUMN IF NOT EXISTS inputs_hash TEXT;   -- for tables created before it existed

ALTER TABLE fantasy_result_windows ENABLE ROW LEVEL SECURITY;      -- no policies: service role only
ALTER TABLE fantasy_team_window_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_matchup_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE fantasy_results_runs ENABLE ROW LEVEL SECURITY;

-- The window's freeze time: 6:00 AM Eastern on the day after its end date.
CREATE OR REPLACE FUNCTION fantasy_window_freeze_at(p_end_date DATE)
RETURNS TIMESTAMPTZ LANGUAGE sql IMMUTABLE AS $$
  SELECT ((p_end_date + 1)::TIMESTAMP + TIME '06:00') AT TIME ZONE 'America/New_York'
$$;

-- Every configured team's seven slots with the game that counts, its points and a state:
--   final    the slot is finished (including a specified postponed or cancelled game, and a DNP with no game left)
--   waiting  the counting game is not final (or its final box score is not in yet), or the window has not ended
--            for a player with no game or only postponed/cancelled games and no specified game
--   no_game  no eligible game in an ended window: 0 points, finished
--   stale    the specified game is no longer in the window for the player's college: needs review
--   missing  no lineup or empty slot, or (after the window ends) a final game with no box score: needs review
-- The game for a blank slot is fantasy_default_game, the same choice the scoreboard makes. Only player_games (the final
-- box score) proves a game finished; live_player_games supplies provisional points while a game is unfinished.
CREATE OR REPLACE FUNCTION fantasy_slot_states(
  p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_as_of TIMESTAMPTZ DEFAULT clock_timestamp()
) RETURNS TABLE (
  fantasy_team_id INTEGER, slot TEXT, part TEXT, player_id INTEGER, saved_game_id INTEGER,
  game_id INTEGER, points INTEGER, state TEXT
) LANGUAGE sql STABLE SET search_path = public AS $$
  WITH w AS (
    SELECT start_date, end_date, (p_as_of AT TIME ZONE 'America/New_York')::DATE > end_date AS ended
    FROM fantasy_weeks WHERE season = p_season AND season_type = p_season_type AND week = p_week
  ), slots AS (
    SELECT t.fantasy_team_id, s.slot, s.part, s.ord, s.player_id, s.saved_game_id
    FROM fantasy_teams t
    CROSS JOIN w
    LEFT JOIN fantasy_lineups l ON l.season = p_season AND l.season_type = p_season_type AND l.week = p_week
      AND l.fantasy_team_id = t.fantasy_team_id
    CROSS JOIN LATERAL (VALUES
      ('C', 'starters', 1, l.center_id, l.center_game_id), ('F1', 'starters', 2, l.forward1_id, l.forward1_game_id),
      ('F2', 'starters', 3, l.forward2_id, l.forward2_game_id), ('G1', 'starters', 4, l.guard1_id, l.guard1_game_id),
      ('G2', 'starters', 5, l.guard2_id, l.guard2_game_id), ('T1', 't1', 6, l.t1_id, l.t1_game_id),
      ('T2', 't2', 7, l.t2_id, l.t2_game_id)
    ) AS s(slot, part, ord, player_id, saved_game_id)
  ), cand AS (
    -- The player's college games in the window (Eastern tip day, no exhibitions), with what each game says.
    SELECT s.fantasy_team_id, s.slot, g.game_id,
      COALESCE(g.status, '') ILIKE 'final%' AS is_final,
      COALESCE(g.status, '') ILIKE '%cancel%' OR COALESCE(g.status, '') ILIKE '%postpone%' AS is_off,
      EXISTS (SELECT 1 FROM player_games x WHERE x.game_id = g.game_id AND x.team_id = p.team_id) AS has_box
    FROM slots s
    JOIN players p ON p.player_id = s.player_id
    CROSS JOIN w
    JOIN games g ON (g.home_team_id = p.team_id OR g.away_team_id = p.team_id)
      AND COALESCE((g.game_datetime AT TIME ZONE 'America/New_York')::DATE, g.game_date) BETWEEN w.start_date AND w.end_date
      AND g.is_exhibition IS NOT TRUE
  ), picked AS (
    SELECT s.*, w.ended, p.pinned_game,
      COALESCE(p.pinned_game, fantasy_default_game(s.player_id, w.start_date, w.end_date)) AS used_game
    FROM slots s CROSS JOIN w
    -- pinned_game is a saved game 2 or later; a blank slot or a saved game 1 follows the default.
    CROSS JOIN LATERAL (SELECT fantasy_pinned_game(s.player_id, s.saved_game_id, w.start_date, w.end_date) AS pinned_game) p
  )
  SELECT pk.fantasy_team_id, pk.slot, pk.part, pk.player_id, pk.saved_game_id,
    CASE WHEN pk.pinned_game IS NOT NULL AND c.game_id IS NULL THEN NULL ELSE pk.used_game END,
    CASE WHEN pk.pinned_game IS NOT NULL AND c.game_id IS NULL THEN 0
         WHEN c.is_final AND c.has_box THEN COALESCE(pg.pts, 0)
         ELSE COALESCE(pg.pts, lpg.pts, 0) END::INTEGER,
    CASE
      WHEN pk.player_id IS NULL THEN 'missing'
      WHEN pk.pinned_game IS NOT NULL AND c.game_id IS NULL THEN 'stale'
      WHEN pk.used_game IS NULL THEN CASE WHEN pk.ended THEN 'no_game' ELSE 'waiting' END
      WHEN c.is_off THEN CASE
        WHEN pk.pinned_game IS NOT NULL THEN 'final'
        -- A blank slot lands on an off game only when nothing else is left: wait for the window to end (a game may be
        -- rescheduled into it), then any final game still needs its box score.
        WHEN NOT pk.ended THEN 'waiting'
        WHEN EXISTS (SELECT 1 FROM cand o WHERE o.fantasy_team_id = pk.fantasy_team_id
          AND o.slot = pk.slot AND o.is_final AND NOT o.has_box) THEN 'missing'
        ELSE 'final' END
      WHEN NOT c.is_final THEN 'waiting'
      WHEN NOT c.has_box THEN CASE WHEN pk.ended THEN 'missing' ELSE 'waiting' END
      WHEN pk.pinned_game IS NOT NULL THEN 'final'
      WHEN COALESCE(pg.minutes, lpg.minutes, 0) > 0
        OR COALESCE(pg.pts, lpg.pts, 0) + COALESCE(pg.fga, lpg.fga, 0) + COALESCE(pg.fta, lpg.fta, 0)
         + COALESCE(pg.reb, lpg.reb, 0) + COALESCE(pg.ast, lpg.ast, 0) + COALESCE(pg.pf, lpg.pf, 0) > 0 THEN 'final'
      -- A DNP default game is chosen only when no unfinished game remains; every final game needs its box score.
      WHEN EXISTS (SELECT 1 FROM cand o WHERE o.fantasy_team_id = pk.fantasy_team_id AND o.slot = pk.slot
        AND o.is_final AND NOT o.has_box) THEN CASE WHEN pk.ended THEN 'missing' ELSE 'waiting' END
      ELSE 'final'
    END
  FROM picked pk
  LEFT JOIN cand c ON c.fantasy_team_id = pk.fantasy_team_id AND c.slot = pk.slot AND c.game_id = pk.used_game
  LEFT JOIN player_games pg ON pg.player_id = pk.player_id AND pg.game_id = pk.used_game
  LEFT JOIN live_player_games lpg ON lpg.player_id = pk.player_id AND lpg.game_id = pk.used_game
  ORDER BY pk.fantasy_team_id, pk.ord
$$;

-- One matchup's decision, mirrored by decideFromParts in lib/matchupResults.mjs (parity-tested).
-- Each side: {"team": id, "starters": {"points": n, "state": s}, "t1": {...}, "t2": {...}}, state final, waiting or review.
CREATE OR REPLACE FUNCTION fantasy_decide_matchup(p_a JSONB, p_b JSONB)
RETURNS JSONB LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  part TEXT;
  a_points INTEGER;
  b_points INTEGER;
BEGIN
  FOREACH part IN ARRAY ARRAY['starters', 't1', 't2'] LOOP
    IF p_a->part->>'state' = 'review' OR p_b->part->>'state' = 'review' THEN
      RETURN jsonb_build_object('status', 'review', 'review_reason', 'Missing or stale ' || part || ' data');
    END IF;
    a_points := (p_a->part->>'points')::INTEGER;
    b_points := (p_b->part->>'points')::INTEGER;
    -- Early decision (starters only): a side with no starter left to play cannot gain points, so an opponent already
    -- ahead of it has clinched the matchup. Equal points keep waiting.
    IF part = 'starters' AND (p_a->part->>'state' = 'final') <> (p_b->part->>'state' = 'final') THEN
      IF p_a->part->>'state' = 'final' AND b_points > a_points THEN
        RETURN jsonb_build_object('status', 'decided', 'decided_by', part, 'winner', (p_b->>'team')::INTEGER);
      ELSIF p_b->part->>'state' = 'final' AND a_points > b_points THEN
        RETURN jsonb_build_object('status', 'decided', 'decided_by', part, 'winner', (p_a->>'team')::INTEGER);
      END IF;
    END IF;
    IF p_a->part->>'state' <> 'final' OR p_b->part->>'state' <> 'final' THEN
      RETURN jsonb_build_object('status', 'waiting', 'waiting_for', part);
    END IF;
    IF a_points <> b_points THEN
      RETURN jsonb_build_object('status', 'decided', 'decided_by', part,
        'winner', CASE WHEN a_points > b_points THEN (p_a->>'team')::INTEGER ELSE (p_b->>'team')::INTEGER END);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('status', 'review', 'review_reason', 'Tied through T2');
END $$;

-- Recomputes one live window: team scores, OW, and the computed columns of each current matchup.
-- Matchups no longer paired are removed (with any override on them: the window was not frozen yet).
CREATE OR REPLACE FUNCTION fantasy_results_capture(p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_as_of TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  WITH s AS (SELECT * FROM fantasy_slot_states(p_season, p_season_type, p_week, p_as_of)),
  part_state AS (
    SELECT s.fantasy_team_id, s.part,
      SUM(s.points)::INTEGER AS points,
      CASE WHEN bool_or(s.state IN ('stale', 'missing')) THEN 'review'
           WHEN bool_or(s.state = 'waiting') THEN 'waiting' ELSE 'final' END AS state
    FROM s GROUP BY s.fantasy_team_id, s.part
  ), team AS (
    SELECT t.fantasy_team_id,
      MAX(ps.points) FILTER (WHERE ps.part = 'starters') AS starter_points,
      MAX(ps.points) FILTER (WHERE ps.part = 't1') AS t1_points,
      MAX(ps.points) FILTER (WHERE ps.part = 't2') AS t2_points,
      MAX(ps.state) FILTER (WHERE ps.part = 'starters') AS starters_state,
      MAX(ps.state) FILTER (WHERE ps.part = 't1') AS t1_state,
      MAX(ps.state) FILTER (WHERE ps.part = 't2') AS t2_state,
      (SELECT jsonb_agg(jsonb_build_object('slot', x.slot, 'player_id', x.player_id, 'saved_game_id', x.saved_game_id,
         'game_id', x.game_id, 'points', x.points, 'state', x.state) ORDER BY x.slot) FROM s x WHERE x.fantasy_team_id = t.fantasy_team_id) AS slots
    FROM fantasy_teams t JOIN part_state ps ON ps.fantasy_team_id = t.fantasy_team_id
    GROUP BY t.fantasy_team_id
  ), c0 AS (
    -- Overall Win: the top starting five among all teams. Teams tied for it go to T1, then T2, like a normal game; teams
    -- still tied after T2 share it. NULL means undecided (a needed part is not final or is in review).
    SELECT team.*,
      bool_and(starters_state = 'final') OVER () AS all_final,
      starter_points = MAX(starter_points) OVER () AS in0
    FROM team
  ), c1 AS (
    SELECT c0.*, COUNT(*) FILTER (WHERE in0) OVER () AS n0,
      COALESCE(bool_and(t1_state = 'final') FILTER (WHERE in0) OVER (), FALSE) AS t1_ready,
      MAX(COALESCE(t1_points, 0)) FILTER (WHERE in0) OVER () AS top_t1
    FROM c0
  ), c2 AS (
    SELECT c1.*, (in0 AND t1_ready AND COALESCE(t1_points, 0) = top_t1) AS in1 FROM c1
  ), c3 AS (
    SELECT c2.*, COUNT(*) FILTER (WHERE in1) OVER () AS n1,
      COALESCE(bool_and(t2_state = 'final') FILTER (WHERE in1) OVER (), FALSE) AS t2_ready,
      MAX(COALESCE(t2_points, 0)) FILTER (WHERE in1) OVER () AS top_t2
    FROM c2
  ), ow AS (
    SELECT c3.*, CASE
      WHEN p_season_type <> 'regular' THEN NULL   -- OW exists only in the regular season
      WHEN NOT all_final THEN NULL
      WHEN n0 = 1 THEN in0
      WHEN NOT t1_ready THEN CASE WHEN in0 THEN NULL ELSE FALSE END
      WHEN n1 = 1 THEN in1
      WHEN NOT t2_ready THEN CASE WHEN in1 THEN NULL ELSE FALSE END
      ELSE in1 AND COALESCE(t2_points, 0) = top_t2
    END AS overall_win
    FROM c3
  )
  INSERT INTO fantasy_team_window_scores (season, season_type, week, fantasy_team_id, starter_points, t1_points, t2_points,
    starters_state, t1_state, t2_state, overall_win, slots, captured_at)
  SELECT p_season, p_season_type, p_week, fantasy_team_id, starter_points, t1_points, t2_points,
    starters_state, t1_state, t2_state, overall_win, slots, p_as_of FROM ow
  ON CONFLICT (season, season_type, week, fantasy_team_id) DO UPDATE SET
    starter_points = EXCLUDED.starter_points, t1_points = EXCLUDED.t1_points, t2_points = EXCLUDED.t2_points,
    starters_state = EXCLUDED.starters_state, t1_state = EXCLUDED.t1_state, t2_state = EXCLUDED.t2_state,
    overall_win = EXCLUDED.overall_win, slots = EXCLUDED.slots, captured_at = EXCLUDED.captured_at;

  WITH pairs AS (
    SELECT DISTINCT LEAST(fantasy_team_id, opponent_fantasy_team_id) AS team_a, GREATEST(fantasy_team_id, opponent_fantasy_team_id) AS team_b
    FROM fantasy_matchups WHERE season = p_season AND season_type = p_season_type AND week = p_week
      AND fantasy_team_id <> opponent_fantasy_team_id
  ), side AS (
    SELECT fantasy_team_id, jsonb_build_object('team', fantasy_team_id,
      'starters', jsonb_build_object('points', starter_points, 'state', starters_state),
      't1', jsonb_build_object('points', t1_points, 'state', t1_state),
      't2', jsonb_build_object('points', t2_points, 'state', t2_state)) AS doc, slots
    FROM fantasy_team_window_scores WHERE season = p_season AND season_type = p_season_type AND week = p_week
  ), decided AS (
    SELECT pairs.*, fantasy_decide_matchup(a.doc, b.doc) AS d,
      md5(jsonb_build_array(a.doc, a.slots, b.doc, b.slots)::TEXT) AS inputs_hash
    FROM pairs JOIN side a ON a.fantasy_team_id = pairs.team_a JOIN side b ON b.fantasy_team_id = pairs.team_b
  )
  INSERT INTO fantasy_matchup_results AS r (season, season_type, week, team_a, team_b, status, waiting_for, winner, decided_by, review_reason, inputs_hash, captured_at)
  SELECT p_season, p_season_type, p_week, team_a, team_b, d->>'status', d->>'waiting_for', (d->>'winner')::INTEGER,
    d->>'decided_by', d->>'review_reason', inputs_hash, p_as_of FROM decided
  ON CONFLICT (season, season_type, week, team_a, team_b) DO UPDATE SET
    status = EXCLUDED.status, waiting_for = EXCLUDED.waiting_for, winner = EXCLUDED.winner,
    decided_by = EXCLUDED.decided_by, review_reason = EXCLUDED.review_reason, captured_at = EXCLUDED.captured_at,
    inputs_hash = EXCLUDED.inputs_hash,
    -- A changed score or lineup input invalidates an open form even when the winner stays the same.
    version = CASE WHEN (r.status, r.waiting_for, r.winner, r.decided_by, r.review_reason, r.inputs_hash)
                        IS DISTINCT FROM (EXCLUDED.status, EXCLUDED.waiting_for, EXCLUDED.winner, EXCLUDED.decided_by,
                                          EXCLUDED.review_reason, EXCLUDED.inputs_hash)
                   THEN nextval('fantasy_matchup_results_version_seq') ELSE r.version END;

  DELETE FROM fantasy_matchup_results r
  WHERE r.season = p_season AND r.season_type = p_season_type AND r.week = p_week
    AND NOT EXISTS (SELECT 1 FROM fantasy_matchups m WHERE m.season = p_season AND m.season_type = p_season_type
      AND m.week = p_week AND LEAST(m.fantasy_team_id, m.opponent_fantasy_team_id) = r.team_a
      AND GREATEST(m.fantasy_team_id, m.opponent_fantasy_team_id) = r.team_b);
END $$;

-- A fingerprint of everything a member sees for a window: team scores, slot inputs and states, pairs, computed results
-- and overrides. Capture times are left out so an identical recapture keeps the same token.
CREATE OR REPLACE FUNCTION fantasy_results_token(p_season INTEGER, p_season_type TEXT, p_week INTEGER)
RETURNS TEXT LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT md5(
    COALESCE((SELECT jsonb_agg(jsonb_build_array(fantasy_team_id, starter_points, t1_points, t2_points, starters_state,
      t1_state, t2_state, overall_win, slots) ORDER BY fantasy_team_id)::TEXT FROM fantasy_team_window_scores
      WHERE season = p_season AND season_type = p_season_type AND week = p_week), '[]')
    || COALESCE((SELECT jsonb_agg(jsonb_build_array(team_a, team_b, status, waiting_for, winner, decided_by, review_reason,
      override_winner, override_by, inputs_changed)
      ORDER BY team_a, team_b)::TEXT FROM fantasy_matchup_results
      WHERE season = p_season AND season_type = p_season_type AND week = p_week), '[]'))
$$;

-- Freezes a window from the capture just taken. Anything unfinished becomes review.
DROP FUNCTION IF EXISTS fantasy_results_freeze(INTEGER, TEXT, INTEGER, TIMESTAMPTZ, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION fantasy_results_freeze(p_season INTEGER, p_season_type TEXT, p_week INTEGER,
  p_as_of TIMESTAMPTZ, p_by TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE fantasy_matchup_results SET
    status = 'review', review_reason = 'Unfinished at the freeze',
    waiting_for = NULL, winner = NULL, decided_by = NULL, version = nextval('fantasy_matchup_results_version_seq')
  WHERE season = p_season AND season_type = p_season_type AND week = p_week AND status = 'waiting';
  UPDATE fantasy_result_windows SET state = 'frozen', frozen_at = p_as_of, frozen_by = p_by,
    snapshot = fantasy_results_token(p_season, p_season_type, p_week)
  WHERE season = p_season AND season_type = p_season_type AND week = p_week;
END $$;

-- After a freeze, flags results whose pairing or lineups changed, and adds a review row for a pairing made after the freeze.
-- Frozen scores and computed results are never rewritten.
CREATE OR REPLACE FUNCTION fantasy_results_flag_changes(p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_as_of TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE fantasy_matchup_results r SET inputs_changed = TRUE, version = nextval('fantasy_matchup_results_version_seq')
  WHERE r.season = p_season AND r.season_type = p_season_type AND r.week = p_week AND NOT r.inputs_changed
    AND (
      NOT EXISTS (SELECT 1 FROM fantasy_matchups m WHERE m.season = p_season AND m.season_type = p_season_type
        AND m.week = p_week AND LEAST(m.fantasy_team_id, m.opponent_fantasy_team_id) = r.team_a
        AND GREATEST(m.fantasy_team_id, m.opponent_fantasy_team_id) = r.team_b)
      OR EXISTS (
        SELECT 1 FROM fantasy_team_window_scores sc
        CROSS JOIN LATERAL (SELECT jsonb_agg(jsonb_build_array(x->>'slot', x->'player_id', x->'saved_game_id') ORDER BY x->>'slot') AS v
                            FROM jsonb_array_elements(sc.slots) x) frozen
        LEFT JOIN fantasy_lineups l ON l.season = p_season AND l.season_type = p_season_type AND l.week = p_week
          AND l.fantasy_team_id = sc.fantasy_team_id
        CROSS JOIN LATERAL (SELECT jsonb_agg(jsonb_build_array(c.slot, to_jsonb(c.player_id), to_jsonb(c.game_id)) ORDER BY c.slot) AS v
          FROM (VALUES ('C', l.center_id, l.center_game_id), ('F1', l.forward1_id, l.forward1_game_id),
            ('F2', l.forward2_id, l.forward2_game_id), ('G1', l.guard1_id, l.guard1_game_id),
            ('G2', l.guard2_id, l.guard2_game_id), ('T1', l.t1_id, l.t1_game_id), ('T2', l.t2_id, l.t2_game_id)
          ) AS c(slot, player_id, game_id)) now_lineup
        WHERE sc.season = p_season AND sc.season_type = p_season_type AND sc.week = p_week
          AND sc.fantasy_team_id IN (r.team_a, r.team_b) AND frozen.v IS DISTINCT FROM now_lineup.v
      )
    );
  INSERT INTO fantasy_matchup_results (season, season_type, week, team_a, team_b, status, review_reason, inputs_changed, captured_at)
  SELECT DISTINCT p_season, p_season_type, p_week, LEAST(m.fantasy_team_id, m.opponent_fantasy_team_id),
    GREATEST(m.fantasy_team_id, m.opponent_fantasy_team_id), 'review', 'Paired after the freeze', TRUE, p_as_of
  FROM fantasy_matchups m
  WHERE m.season = p_season AND m.season_type = p_season_type AND m.week = p_week AND m.fantasy_team_id <> m.opponent_fantasy_team_id
  ON CONFLICT DO NOTHING;
END $$;

-- The scheduled recorder (pg_cron, every 15 minutes, so one run starts at 6:00 AM ET). For each window that has started,
-- under the same advisory lock as commissioner saves and locks, with the clock read after the lock is held:
--   before the freeze time: capture (live);
--   in the 6:00-6:02 AM run of a window already being recorded: capture, then freeze from that capture. The cutoff is
--   the moment this run reads the data (Confirmed 7 as amended 2026-12-08: normally seconds after 6:00, at most 2 minutes);
--   otherwise (the 6 AM run was missed, or the first-ever run of the window comes after its freeze time): capture for
--   display and wait for Andrew or Sam to confirm the scores.
-- A failure in one window is logged and does not stop the others.
CREATE OR REPLACE FUNCTION record_matchup_results(p_as_of TIMESTAMPTZ DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  w RECORD;
  st RECORD;
  now_ts TIMESTAMPTZ;
  freeze_time TIMESTAMPTZ;
  recorded BOOLEAN;
  n_captured INTEGER := 0;
  n_frozen INTEGER := 0;
  n_confirm INTEGER := 0;
  errs JSONB := '[]';
BEGIN
  FOR w IN SELECT season, season_type, week, end_date FROM fantasy_weeks
           WHERE start_date <= (COALESCE(p_as_of, clock_timestamp()) AT TIME ZONE 'America/New_York')::DATE
           ORDER BY season, season_type, week LOOP
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('window:' || w.season || ':' || w.season_type || ':' || w.week));
      now_ts := COALESCE(p_as_of, clock_timestamp());
      freeze_time := fantasy_window_freeze_at(w.end_date);
      SELECT * INTO st FROM fantasy_result_windows WHERE season = w.season AND season_type = w.season_type AND week = w.week;
      recorded := FOUND;  -- false for a window that ended before recording began
      IF recorded AND st.state = 'frozen' THEN
        PERFORM fantasy_results_flag_changes(w.season, w.season_type, w.week, now_ts);
      ELSIF recorded AND st.state = 'needs_confirmation' THEN
        NULL;  -- kept as captured; the member's confirmation recaptures and checks the snapshot
      ELSE
        PERFORM fantasy_results_capture(w.season, w.season_type, w.week, now_ts);
        INSERT INTO fantasy_result_windows (season, season_type, week, state, freeze_at, last_captured_at, late, snapshot)
        VALUES (w.season, w.season_type, w.week,
          CASE WHEN now_ts < freeze_time THEN 'live'
               WHEN recorded AND now_ts < freeze_time + INTERVAL '2 minutes' THEN 'live'   -- frozen just below
               ELSE 'needs_confirmation' END,
          freeze_time, now_ts, recorded AND now_ts >= freeze_time + INTERVAL '2 minutes',
          fantasy_results_token(w.season, w.season_type, w.week))
        ON CONFLICT (season, season_type, week) DO UPDATE SET
          state = EXCLUDED.state, freeze_at = EXCLUDED.freeze_at, last_captured_at = EXCLUDED.last_captured_at,
          late = EXCLUDED.late, snapshot = EXCLUDED.snapshot;
        IF recorded AND now_ts >= freeze_time AND now_ts < freeze_time + INTERVAL '2 minutes' THEN
          PERFORM fantasy_results_freeze(w.season, w.season_type, w.week, now_ts, 'schedule');
          n_frozen := n_frozen + 1;
        ELSIF now_ts >= freeze_time THEN
          n_confirm := n_confirm + 1;
        ELSE
          n_captured := n_captured + 1;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      errs := errs || jsonb_build_array(jsonb_build_object('window', w.season || ':' || w.season_type || ':' || w.week, 'error', SQLERRM));
    END;
  END LOOP;
  INSERT INTO fantasy_results_runs (ran_at, captured, frozen, needs_confirmation, errors)
  VALUES (COALESCE(p_as_of, clock_timestamp()), n_captured, n_frozen, n_confirm, errs);
  RETURN jsonb_build_object('captured', n_captured, 'frozen', n_frozen, 'needs_confirmation', n_confirm, 'errors', errs);
END $$;

-- Member confirmation of a window waiting for one: recapture from current data, and freeze only if the result is
-- exactly what the member was shown (p_snapshot, from fantasy_result_windows.snapshot). If anything changed, the
-- fresh capture is kept for display and 'changed' is returned, so the member reviews the new numbers first.
DROP FUNCTION IF EXISTS results_confirm_window(INTEGER, TEXT, INTEGER, TEXT);
CREATE OR REPLACE FUNCTION results_confirm_window(p_season INTEGER, p_season_type TEXT, p_week INTEGER, p_by TEXT, p_snapshot TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  as_of TIMESTAMPTZ;
  token TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('window:' || p_season || ':' || p_season_type || ':' || p_week));
  as_of := clock_timestamp();
  IF NOT EXISTS (SELECT 1 FROM fantasy_result_windows WHERE season = p_season AND season_type = p_season_type
                 AND week = p_week AND state = 'needs_confirmation') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_pending');
  END IF;
  PERFORM fantasy_results_capture(p_season, p_season_type, p_week, as_of);
  token := fantasy_results_token(p_season, p_season_type, p_week);
  UPDATE fantasy_result_windows SET last_captured_at = as_of, snapshot = token
  WHERE season = p_season AND season_type = p_season_type AND week = p_week;
  IF token IS DISTINCT FROM p_snapshot THEN
    RETURN jsonb_build_object('ok', false, 'error', 'changed');
  END IF;
  PERFORM fantasy_results_freeze(p_season, p_season_type, p_week, as_of, p_by);
  RETURN jsonb_build_object('ok', true);
END $$;

-- Member override (p_winner set) or reopen (p_winner NULL: clear the override). p_version is the row version the
-- member saw; a change since then is a conflict. The computed result and the scores are never touched.
DROP FUNCTION IF EXISTS results_set_override(INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, INTEGER);
CREATE OR REPLACE FUNCTION results_set_override(p_season INTEGER, p_season_type TEXT, p_week INTEGER,
  p_team_a INTEGER, p_team_b INTEGER, p_winner INTEGER, p_by TEXT, p_version BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_version BIGINT;
  saved_version BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('window:' || p_season || ':' || p_season_type || ':' || p_week));
  SELECT version INTO current_version FROM fantasy_matchup_results
  WHERE season = p_season AND season_type = p_season_type AND week = p_week AND team_a = p_team_a AND team_b = p_team_b
  FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'unknown'); END IF;
  IF current_version <> p_version THEN RETURN jsonb_build_object('ok', false, 'error', 'conflict'); END IF;
  IF p_winner IS NOT NULL AND p_winner NOT IN (p_team_a, p_team_b) THEN RETURN jsonb_build_object('ok', false, 'error', 'invalid'); END IF;
  UPDATE fantasy_matchup_results SET
    override_winner = p_winner,
    override_by = CASE WHEN p_winner IS NULL THEN NULL ELSE p_by END,
    override_at = CASE WHEN p_winner IS NULL THEN NULL ELSE clock_timestamp() END,
    version = nextval('fantasy_matchup_results_version_seq')
  WHERE season = p_season AND season_type = p_season_type AND week = p_week AND team_a = p_team_a AND team_b = p_team_b
  RETURNING version INTO saved_version;
  -- Keep an unfrozen window's snapshot describing what the page now shows, so a confirmation from a page loaded
  -- before this override is refused as 'changed'.
  UPDATE fantasy_result_windows SET snapshot = fantasy_results_token(p_season, p_season_type, p_week)
  WHERE season = p_season AND season_type = p_season_type AND week = p_week AND state <> 'frozen';
  RETURN jsonb_build_object('ok', true, 'version', saved_version);
END $$;

-- Everything the Admin results list shows, read in one statement so it is one consistent snapshot. Each window's
-- snapshot is computed here from the same rows that are returned, so a confirmation names exactly what was displayed
-- (a change followed by its reversal in between separate reads can no longer pair one page with another state's token).
CREATE OR REPLACE FUNCTION results_preview()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'windows', COALESCE((SELECT jsonb_agg(to_jsonb(w) || jsonb_build_object('snapshot',
      fantasy_results_token(w.season, w.season_type, w.week))) FROM fantasy_result_windows w), '[]'),
    'results', COALESCE((SELECT jsonb_agg(to_jsonb(r) - 'inputs_hash') FROM fantasy_matchup_results r), '[]'),
    'scores', COALESCE((SELECT jsonb_agg(jsonb_build_object('season', s.season, 'season_type', s.season_type, 'week', s.week,
      'fantasy_team_id', s.fantasy_team_id, 'starter_points', s.starter_points, 't1_points', s.t1_points,
      't2_points', s.t2_points, 'overall_win', s.overall_win)) FROM fantasy_team_window_scores s), '[]'))
$$;

REVOKE ALL ON FUNCTION fantasy_slot_states(INTEGER, TEXT, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION fantasy_results_capture(INTEGER, TEXT, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION fantasy_results_token(INTEGER, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION fantasy_results_freeze(INTEGER, TEXT, INTEGER, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION fantasy_results_flag_changes(INTEGER, TEXT, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION record_matchup_results(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION results_confirm_window(INTEGER, TEXT, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION results_set_override(INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION results_preview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fantasy_slot_states(INTEGER, TEXT, INTEGER, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION record_matchup_results(TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION results_confirm_window(INTEGER, TEXT, INTEGER, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION results_set_override(INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION results_preview() TO service_role;

-- First deployment, in this order:
-- 1. Run this file. 2. Deploy the app.
-- 3. Run the recorder once by hand: SELECT public.record_matchup_results();  and check its "errors" (also in
--    fantasy_results_runs). Windows that ended earlier (Round 1) now show in Admin > Weeks as "Needs confirmation".
-- 4. Andrew or Sam reviews each and clicks "Confirm and freeze" (an override alone does not confirm a window).
-- 5. Enable pg_cron (Supabase dashboard > Database > Extensions), then schedule it; */15 includes the 6:00 AM run:
--    SELECT cron.schedule('matchup-results', '*/15 * * * *', 'SELECT public.record_matchup_results()');
--    Remove later: SELECT cron.unschedule('matchup-results');   (frozen results stay)
