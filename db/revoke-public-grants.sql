-- Tighten database permissions (tasks/audit-access.md, H1/L13). NOT applied yet; review, then run in the Supabase SQL editor. Safe to run again.
-- Today every table has row-level security on, so signed-out and signed-in Supabase users cannot write.
-- But the `anon` and `authenticated` roles still hold full table grants (INSERT, UPDATE, DELETE, TRUNCATE), so
-- row-level security is the only barrier. The app itself uses only the service role (server side), which is not affected.
-- This removes every grant from those two roles on every table, view and sequence in `public`, then restores read access
-- only for the four tables that have a public read policy (the public draft board, live scores, pairwise comparisons).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname, c.relkind
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
  LOOP
    IF r.relkind = 'S' THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, authenticated', r.relname);
    ELSE
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', r.relname);
    END IF;
  END LOOP;
END $$;

GRANT SELECT ON public.draft_configurations, public.draft_selections, public.live_player_games, public.pairwise_comparisons
  TO anon, authenticated;

-- Tables created later by this role start with no grants for these two roles.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;

-- Check afterwards (expect only the four tables above, SELECT only):
-- SELECT table_name, grantee, string_agg(privilege_type, ',') FROM information_schema.role_table_grants
--   WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated') GROUP BY 1, 2 ORDER BY 1, 2;
