-- ============================================================================
-- WORKSPHERE: VERIFY STAGE 2 (Migration 018 Reconciliation)
-- Safe for Supabase Dashboard SQL Editor (read-only assertions inside ROLLBACK).
-- Note: Full synthetic runtime suite lives in supabase/tests/verify_018_workflows.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_fn RECORD;
    v_def TEXT;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'interviews' AND column_name = 'updated_at'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 2]: public.interviews.updated_at missing';
    END IF;

    FOR v_fn IN
        SELECT expected_sig
        FROM (
            VALUES
                ('public.withdraw_application(uuid)'),
                ('public.update_application_status(uuid,text,text)'),
                ('public.enforce_interview_integrity()'),
                ('public.mark_conversation_messages_read(uuid)'),
                ('public.withdraw_employment_dispute(uuid,text)'),
                ('public.create_hiring_offer(uuid,date)'),
                ('public.confirm_hiring_offer(uuid)'),
                ('public.resolve_employment_dispute(uuid,text,text,text)')
        ) AS t(expected_sig)
    LOOP
        IF to_regprocedure(v_fn.expected_sig) IS NULL THEN
            RAISE EXCEPTION 'FAIL [Stage 2]: Missing function %', v_fn.expected_sig;
        END IF;
    END LOOP;

    -- Confirm upgraded 006/009 RPCs actually carry 018 block & self-dispute guards
    SELECT pg_get_functiondef(to_regprocedure('public.create_hiring_offer(uuid,date)')) INTO v_def;
    IF v_def NOT ILIKE '%is_users_blocked%' THEN
        RAISE EXCEPTION 'FAIL [Stage 2]: create_hiring_offer still uses pre-018 definition';
    END IF;

    SELECT pg_get_functiondef(to_regprocedure('public.confirm_hiring_offer(uuid)')) INTO v_def;
    IF v_def NOT ILIKE '%is_users_blocked%' THEN
        RAISE EXCEPTION 'FAIL [Stage 2]: confirm_hiring_offer still uses pre-018 definition';
    END IF;

    SELECT pg_get_functiondef(to_regprocedure('public.resolve_employment_dispute(uuid,text,text,text)')) INTO v_def;
    IF v_def NOT ILIKE '%reported_user_id%' THEN
        RAISE EXCEPTION 'FAIL [Stage 2]: resolve_employment_dispute still uses pre-018 definition';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal
          AND c.relname = 'interviews' AND t.tgname = 'trg_enforce_interview_integrity'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 2]: trg_enforce_interview_integrity missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 2]: public.messages missing from supabase_realtime';
    END IF;
END $$;

ROLLBACK;
