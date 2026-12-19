-- Game dates follow the schedule (tasks/game-date-sync.md).
-- games is the source: game_date is the Eastern calendar day of game_datetime. player_games and
-- live_player_games copy game_date from games, so a writer that sends a UTC day (an old collector
-- copy) is overwritten. Safe to run again. Run in the Supabase SQL editor.

CREATE OR REPLACE FUNCTION games_set_eastern_date() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- A row with no tip time keeps the date it was given (postponed games keep their old date).
  IF NEW.game_datetime IS NOT NULL THEN
    NEW.game_date := (NEW.game_datetime AT TIME ZONE 'America/New_York')::DATE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS games_eastern_date ON games;
CREATE TRIGGER games_eastern_date
  BEFORE INSERT OR UPDATE OF game_datetime, game_date ON games
  FOR EACH ROW EXECUTE FUNCTION games_set_eastern_date();

CREATE OR REPLACE FUNCTION stat_rows_copy_game_date() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  schedule_date DATE;
BEGIN
  SELECT g.game_date INTO schedule_date FROM games g WHERE g.game_id = NEW.game_id;
  -- A game_id with no schedule row keeps what the writer sent.
  IF schedule_date IS NOT NULL THEN
    NEW.game_date := schedule_date;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS player_games_schedule_date ON player_games;
CREATE TRIGGER player_games_schedule_date
  BEFORE INSERT OR UPDATE OF game_id, game_date ON player_games
  FOR EACH ROW EXECUTE FUNCTION stat_rows_copy_game_date();

DROP TRIGGER IF EXISTS live_player_games_schedule_date ON live_player_games;
CREATE TRIGGER live_player_games_schedule_date
  BEFORE INSERT OR UPDATE OF game_id, game_date ON live_player_games
  FOR EACH ROW EXECUTE FUNCTION stat_rows_copy_game_date();

CREATE OR REPLACE FUNCTION games_push_date_to_stats() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.game_date IS NOT NULL AND NEW.game_date IS DISTINCT FROM OLD.game_date THEN
    UPDATE player_games SET game_date = NEW.game_date WHERE game_id = NEW.game_id AND game_date IS DISTINCT FROM NEW.game_date;
    UPDATE live_player_games SET game_date = NEW.game_date WHERE game_id = NEW.game_id AND game_date IS DISTINCT FROM NEW.game_date;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS games_date_to_stats ON games;
CREATE TRIGGER games_date_to_stats
  AFTER UPDATE OF game_date, game_datetime ON games
  FOR EACH ROW EXECUTE FUNCTION games_push_date_to_stats();

-- One-time backfill (no-op when everything already agrees).
UPDATE games SET game_date = (game_datetime AT TIME ZONE 'America/New_York')::DATE
WHERE game_datetime IS NOT NULL AND game_date IS DISTINCT FROM (game_datetime AT TIME ZONE 'America/New_York')::DATE;
UPDATE player_games pg SET game_date = g.game_date FROM games g
WHERE g.game_id = pg.game_id AND g.game_date IS NOT NULL AND pg.game_date IS DISTINCT FROM g.game_date;
UPDATE live_player_games lp SET game_date = g.game_date FROM games g
WHERE g.game_id = lp.game_id AND g.game_date IS NOT NULL AND lp.game_date IS DISTINCT FROM g.game_date;

-- Check: all three should return zero rows.
-- SELECT game_id FROM games WHERE game_datetime IS NOT NULL AND game_date IS DISTINCT FROM (game_datetime AT TIME ZONE 'America/New_York')::DATE;
-- SELECT pg.game_id FROM player_games pg JOIN games g USING (game_id) WHERE pg.game_date IS DISTINCT FROM g.game_date;
-- SELECT lp.game_id FROM live_player_games lp JOIN games g USING (game_id) WHERE lp.game_date IS DISTINCT FROM g.game_date;
