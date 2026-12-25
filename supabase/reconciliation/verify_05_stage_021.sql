-- ============================================================================
-- WORKSPHERE: VERIFY STAGE 5 (Migration 021 Reconciliation)
-- Safe for Supabase Dashboard SQL Editor (read-only assertions inside ROLLBACK).
-- Note: Full synthetic runtime suite lives in supabase/tests/verify_021_integration.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_fn RECORD;
    v_tz_count INTEGER;
BEGIN
    IF to_regclass('public.support_requests') IS NULL THEN
        RAISE EXCEPTION 'FAIL [Stage 5]: public.support_requests table missing';
    END IF;

    IF NOT (
        SELECT relrowsecurity FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'support_requests'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 5]: RLS not enabled on public.support_requests';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'job_translations' AND column_name = 'updated_at'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 5]: public.job_translations.updated_at missing';
    END IF;

    FOR v_fn IN
        SELECT expected_sig
        FROM (
            VALUES
                ('public.get_application_applicant_profile(uuid)'),
                ('public.get_recruiter_applicants_summary(uuid[])'),
                ('public.get_public_job_recruiter_summary(uuid)'),
                ('public.protect_job_translation_integrity()'),
                ('public.guard_initial_job_vacancy_count()'),
                ('public.reconcile_failed_job_notifications(integer)')
        ) AS t(expected_sig)
    LOOP
        IF to_regprocedure(v_fn.expected_sig) IS NULL THEN
            RAISE EXCEPTION 'FAIL [Stage 5]: Missing function %', v_fn.expected_sig;
        END IF;
    END LOOP;

    IF has_function_privilege('anon', 'public.reconcile_failed_job_notifications(integer)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.get_application_applicant_profile(uuid)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL [Stage 5]: Excessive anon EXECUTE grant on 021 RPCs';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal
          AND c.relname = 'jobs' AND t.tgname = 'trg_guard_initial_job_vacancy_count'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 5]: trg_guard_initial_job_vacancy_count missing';
    END IF;

    SELECT COUNT(*) INTO v_tz_count
    FROM public.countries
    WHERE default_timezone IS NOT NULL AND BTRIM(default_timezone) <> '';

    IF v_tz_count < 52 THEN
        RAISE NOTICE 'INFO [Stage 5]: countries.default_timezone populated rows = % (expected >= 52 if all 52 single-zone countries exist)', v_tz_count;
    END IF;
END $$;

ROLLBACK;
