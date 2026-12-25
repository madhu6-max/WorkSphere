-- Incremental migration: Enable Supabase Realtime events for public.jobs so
-- Worldwide Job Map, Find Jobs, and Nearby Jobs automatically synchronize when
-- recruiters publish, edit, move, unpublish, close, expire, delete, or fill jobs.
--
-- Security & Privacy:
--   - Does NOT change any table schema, column, trigger, or RLS policy.
--   - Supabase Realtime evaluates existing RLS policies before broadcasting
--     row events to subscribers; private drafts and blocked/unauthorized rows
--     are never leaked.
--   - Because RLS can legitimately hide transitions OUT of visibility (e.g.,
--     PUBLISHED -> CLOSED/DRAFT/FILLED/expired/deleted), the frontend combines
--     Realtime events with cache invalidation and throttled background revalidation
--     against the authoritative `get_worldwide_job_map` and `find_nearby_jobs` RPCs.
--   - Preserves migrations 001–032 completely untouched.
--
-- Rollback:
--   DO $$
--   BEGIN
--     IF EXISTS (
--       SELECT 1 FROM pg_publication_tables
--       WHERE pubname = 'supabase_realtime'
--         AND schemaname = 'public'
--         AND tablename = 'jobs'
--     ) THEN
--       ALTER PUBLICATION supabase_realtime DROP TABLE public.jobs;
--     END IF;
--   END $$;

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'jobs'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.jobs;
    END IF;
  END IF;
END $$;

COMMIT;
