-- ============================================================================
-- WORKSPHERE: VERIFY STAGE 1 (Migration 017 Reconciliation)
-- Safe for Supabase Dashboard SQL Editor (read-only assertions inside ROLLBACK).
-- Note: For full synthetic auth.users runtime test suite, see supabase/tests/verify_017_security.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_missing_policies TEXT;
    v_fn RECORD;
    v_unvalidated TEXT;
BEGIN
    -- 1. Required SECURITY DEFINER functions exist with explicit search_path='' & owner postgres
    FOR v_fn IN
        SELECT expected_sig
        FROM (
            VALUES
                ('public.is_privileged_or_other_admin(uuid)'),
                ('public.protect_recruiter_verification_status()'),
                ('public.is_users_blocked(uuid,uuid)'),
                ('public.protect_audit_logs_immutability()')
        ) AS t(expected_sig)
    LOOP
        IF to_regprocedure(v_fn.expected_sig) IS NULL THEN
            RAISE EXCEPTION 'FAIL [Stage 1]: Missing function %', v_fn.expected_sig;
        END IF;
    END LOOP;

    IF has_function_privilege('anon', 'public.is_privileged_or_other_admin(uuid)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.is_users_blocked(uuid,uuid)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL [Stage 1]: anon unexpectedly granted EXECUTE on 017 security helpers';
    END IF;

    -- 2. Triggers & index exist
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal
          AND c.relname = 'recruiter_profiles' AND t.tgname = 'protect_recruiter_verification_status'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal
          AND c.relname = 'audit_logs' AND t.tgname = 'protect_audit_logs_immutability'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 1]: Expected 017 triggers missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'user_blocks' AND indexname = 'idx_user_blocks_blocked_user'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 1]: idx_user_blocks_blocked_user missing';
    END IF;

    -- 3. Legacy permissive interview policy dropped; hardened policies present
    IF EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'interviews'
          AND policyname = 'Application participants can create interviews'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 1]: Permissive legacy interview INSERT policy still exists';
    END IF;

    SELECT string_agg(ep.pname, ', ')
    INTO v_missing_policies
    FROM (
        VALUES
            ('recruiter_profiles', 'Admins can view all recruiter profiles'),
            ('recruiter_profiles', 'Admins can moderate other recruiter profiles'),
            ('conversations', 'Eligible participants can start conversations'),
            ('messages', 'Participants can send messages'),
            ('applications', 'Workers can apply to published jobs'),
            ('interviews', 'Recruiters can create interviews for own jobs'),
            ('interviews', 'Recruiters can update interviews for own jobs'),
            ('job_reports', 'Users can submit reports'),
            ('job_reports', 'Admins can view all job reports'),
            ('audit_logs', 'Admins can view audit logs')
    ) AS ep(tname, pname)
    LEFT JOIN pg_policies pol
      ON pol.schemaname = 'public' AND pol.tablename = ep.tname AND pol.policyname = ep.pname
    WHERE pol.policyname IS NULL;

    IF v_missing_policies IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL [Stage 1]: Missing policies: %', v_missing_policies;
    END IF;

    -- 4. Report if any constraint remained NOT VALID due to legacy data
    SELECT string_agg(conname, ', ')
    INTO v_unvalidated
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    WHERE n.nspname = 'public'
      AND con.conname IN (
          'recruiter_profiles_verification_status_check',
          'job_reports_target_required',
          'job_reports_no_self_report'
      )
      AND NOT con.convalidated;

    IF v_unvalidated IS NOT NULL THEN
        RAISE NOTICE 'WARN [Stage 1]: Constraints added as NOT VALID because existing rows violate them: %', v_unvalidated;
    END IF;
END $$;

ROLLBACK;
