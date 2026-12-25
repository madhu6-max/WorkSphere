-- ============================================================================
-- WORKSPHERE: VERIFY STAGE 3 (Migration 019 Reconciliation)
-- Safe for Supabase Dashboard SQL Editor (read-only assertions inside ROLLBACK).
-- Note: Full synthetic runtime suite lives in supabase/tests/verify_019_notifications.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_fn RECORD;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'notification_preferences'
          AND column_name IN ('interview_updates_enabled', 'hiring_updates_enabled', 'trust_safety_enabled')
        GROUP BY table_name
        HAVING COUNT(*) = 3
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 3]: Missing 019 preference columns on public.notification_preferences';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'notifications' AND indexname = 'uq_notifications_job_match_once'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 3]: uq_notifications_job_match_once missing';
    END IF;

    FOR v_fn IN
        SELECT expected_sig
        FROM (
            VALUES
                ('public.protect_notifications_immutability()'),
                ('public.is_notification_enabled_for_user(uuid,text)'),
                ('public.filter_notifications_by_preferences()'),
                ('public._dispatch_matching_job_notifications_internal(uuid)'),
                ('public.notify_matching_workers_for_job(uuid)'),
                ('public.handle_job_published_notifications()'),
                ('public.handle_application_submitted_notification()'),
                ('public.handle_interview_notification()'),
                ('public.handle_new_message_notification()'),
                ('public.handle_employment_lifecycle_notification()')
        ) AS t(expected_sig)
    LOOP
        IF to_regprocedure(v_fn.expected_sig) IS NULL THEN
            RAISE EXCEPTION 'FAIL [Stage 3]: Missing function %', v_fn.expected_sig;
        END IF;
    END LOOP;

    IF has_function_privilege('anon', 'public.notify_matching_workers_for_job(uuid)', 'EXECUTE')
       OR has_function_privilege('authenticated', 'public._dispatch_matching_job_notifications_internal(uuid)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL [Stage 3]: Excessive EXECUTE grant on 019 functions';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal
          AND c.relname = 'jobs' AND t.tgname = 'trg_notify_job_published'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 3]: trg_notify_job_published missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 3]: public.notifications missing from supabase_realtime';
    END IF;
END $$;

ROLLBACK;
