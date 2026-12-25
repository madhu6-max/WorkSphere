-- ============================================================================
-- WORKSPHERE: Runtime Verification & Negative Security Test Suite for 017
-- Note: In Supabase Cloud SQL Editor, inserting directly into `auth.users` or
-- switching to `SET LOCAL ROLE service_role` may be restricted depending on the
-- SQL Editor role's privileges; run full synthetic `auth.users` tests in a
-- staging database with `postgres`/admin SQL access or Supabase API integration tests.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- A. Structural Prechecks (RLS, triggers, functions, integrity exclusions)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_missing TEXT;
BEGIN
    SELECT string_agg(tablename, ', ')
    INTO v_missing
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
          'recruiter_profiles', 'user_blocks', 'conversations',
          'messages', 'applications', 'interviews', 'job_reports', 'audit_logs'
      )
      AND NOT rowsecurity;

    IF v_missing IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: Tables without RLS: %', v_missing;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'protect_recruiter_verification_status'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname = 'protect_audit_logs_immutability'
    ) THEN
        RAISE EXCEPTION 'FAIL: Expected security triggers missing';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.worker_availability'::regclass AND contype = 'u')
       OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.job_schedules'::regclass AND contype = 'u') THEN
        RAISE EXCEPTION 'FAIL: Unexpected UNIQUE constraint on availability or schedule table';
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'account_status'
    ) THEN
        RAISE EXCEPTION 'FAIL: Duplicate account_status column exists on profiles';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- B. Seed synthetic test identities & rows inside the rollback transaction
--    (automatically cleaned up at ROLLBACK)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_worker UUID := '11111111-1111-4111-8111-111111111111';
    v_recruiter UUID := '22222222-2222-4222-8222-222222222222';
    v_other_rec UUID := '55555555-5555-4555-8555-555555555555';
    v_admin UUID := '33333333-3333-4333-8333-333333333333';
    v_outsider UUID := '44444444-4444-4444-8444-444444444444';

    v_job_open UUID := gen_random_uuid();
    v_job_expired UUID := gen_random_uuid();
    v_job_filled UUID := gen_random_uuid();
    v_job_draft UUID := gen_random_uuid();
    v_job_mand_res UUID := gen_random_uuid();
    v_app_valid UUID := gen_random_uuid();
    v_conv_id UUID := gen_random_uuid();
    v_int_id UUID := gen_random_uuid();
    v_resume_worker UUID := gen_random_uuid();
    v_audit_id UUID;
    v_cnt INTEGER;
BEGIN
    INSERT INTO auth.users (id, email)
    VALUES
        (v_worker, 'test-worker-017@example.invalid'),
        (v_recruiter, 'test-recruiter-017@example.invalid'),
        (v_other_rec, 'test-other-rec-017@example.invalid'),
        (v_admin, 'test-admin-017@example.invalid'),
        (v_outsider, 'test-outsider-017@example.invalid')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name)
    VALUES
        (v_worker, 'Worker Test'),
        (v_recruiter, 'Recruiter Test'),
        (v_other_rec, 'Other Recruiter'),
        (v_admin, 'Admin Test'),
        (v_outsider, 'Outsider Test')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role)
    VALUES
        (v_worker, 'JOB_SEEKER'),
        (v_recruiter, 'RECRUITER'),
        (v_other_rec, 'RECRUITER'),
        (v_admin, 'ADMIN')
    ON CONFLICT (user_id, role) DO NOTHING;

    -- Use service_role JWT context to seed initial admin & recruiter profiles
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.recruiter_profiles (user_id, recruiter_type, verification_status)
    VALUES
        (v_recruiter, 'INDIVIDUAL', 'UNVERIFIED'),
        (v_other_rec, 'INDIVIDUAL', 'UNVERIFIED'),
        (v_admin, 'INDIVIDUAL', 'UNVERIFIED')
    ON CONFLICT (user_id) DO NOTHING;

    INSERT INTO public.jobs (id, recruiter_id, title, description, vacancies, filled_vacancies, status, resume_requirement, expires_at)
    VALUES
        (v_job_open, v_recruiter, 'Open Job', 'Valid listing', 2, 0, 'PUBLISHED', 'OPTIONAL', NOW() + interval '7 days'),
        (v_job_expired, v_recruiter, 'Expired Job', 'Past expiry', 2, 0, 'PUBLISHED', 'OPTIONAL', NOW() - interval '1 day'),
        (v_job_filled, v_recruiter, 'Filled Job', 'Zero vacancies', 1, 1, 'PUBLISHED', 'OPTIONAL', NOW() + interval '7 days'),
        (v_job_draft, v_recruiter, 'Draft Job', 'Unpublished', 2, 0, 'DRAFT', 'OPTIONAL', NOW() + interval '7 days'),
        (v_job_mand_res, v_recruiter, 'Resume Job', 'Needs resume', 2, 0, 'PUBLISHED', 'MANDATORY', NOW() + interval '7 days');

    INSERT INTO public.resumes (id, worker_id, file_name, storage_path)
    VALUES (v_resume_worker, v_worker, 'cv.pdf', v_worker::text || '/cv.pdf');

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, metadata)
    VALUES (v_admin, 'TEST_SEED', 'audit_logs', '{"ok":true}'::jsonb)
    RETURNING id INTO v_audit_id;

    -- ------------------------------------------------------------------------
    -- TEST 1: Ordinary recruiter CANNOT self-verify (neither UPDATE nor INSERT)
    --         & cannot forge service_role via user_metadata
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object(
        'role', 'authenticated',
        'sub', v_recruiter::text,
        'user_metadata', json_build_object('role', 'service_role')
    )::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        INSERT INTO public.recruiter_profiles (user_id, recruiter_type, verification_status)
        VALUES (v_recruiter, 'INDIVIDUAL', 'VERIFIED');
        RAISE EXCEPTION 'FAIL: Ordinary recruiter self-verified on INSERT';
    EXCEPTION WHEN insufficient_privilege OR unique_violation THEN NULL;
    END;

    BEGIN
        UPDATE public.recruiter_profiles
        SET verification_status = 'VERIFIED'
        WHERE user_id = v_recruiter;
        RAISE EXCEPTION 'FAIL: Ordinary recruiter self-verified on UPDATE';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Normal business_name update MUST still succeed
    UPDATE public.recruiter_profiles
    SET business_name = 'Legit Shop'
    WHERE user_id = v_recruiter;

    RESET ROLE;

    -- Null verification_status on INSERT normalizes to 'UNVERIFIED' safely
    PERFORM set_config('request.jwt.claims', json_build_object(
        'role', 'authenticated',
        'sub', v_outsider::text
    )::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO public.recruiter_profiles (user_id, recruiter_type, verification_status)
    VALUES (v_outsider, 'INDIVIDUAL', NULL);

    IF (SELECT verification_status FROM public.recruiter_profiles WHERE user_id = v_outsider) <> 'UNVERIFIED' THEN
        RAISE EXCEPTION 'FAIL: NULL verification_status did not normalize to UNVERIFIED on INSERT';
    END IF;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 2: ADMIN CAN verify ANOTHER recruiter, but CANNOT self-verify,
    --         CANNOT set verification_status = NULL, and CANNOT change user_id
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object(
        'role', 'authenticated',
        'sub', v_admin::text
    )::text, true);
    SET LOCAL ROLE authenticated;

    UPDATE public.recruiter_profiles
    SET verification_status = 'VERIFIED'
    WHERE user_id = v_recruiter;

    BEGIN
        UPDATE public.recruiter_profiles
        SET verification_status = 'VERIFIED'
        WHERE user_id = v_admin;
        RAISE EXCEPTION 'FAIL: ADMIN self-verified own recruiter_profiles row';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        UPDATE public.recruiter_profiles
        SET verification_status = NULL
        WHERE user_id = v_recruiter;
        RAISE EXCEPTION 'FAIL: ADMIN updated verification_status to NULL';
    EXCEPTION WHEN not_null_violation OR check_violation OR insufficient_privilege THEN NULL;
    END;

    BEGIN
        UPDATE public.recruiter_profiles
        SET user_id = v_outsider
        WHERE user_id = v_recruiter;
        RAISE EXCEPTION 'FAIL: ADMIN changed recruiter_profiles.user_id';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- ADMIN CAN read audit_logs, CANNOT insert/update/delete audit_logs
    SELECT count(*) INTO v_cnt FROM public.audit_logs WHERE id = v_audit_id;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: ADMIN could not read audit_logs';
    END IF;

    BEGIN
        INSERT INTO public.audit_logs (actor_user_id, action, entity_type)
        VALUES (v_admin, 'CLIENT_INSERT', 'audit_logs');
        RAISE EXCEPTION 'FAIL: Client authenticated role inserted into audit_logs';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        DELETE FROM public.audit_logs WHERE id = v_audit_id;
        RAISE EXCEPTION 'FAIL: Delete succeeded on audit_logs';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 3: service_role JWT CAN set verification_status & INSERT audit_logs;
    --         even service_role cannot DELETE/UPDATE audit_logs
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    SET LOCAL ROLE service_role;

    UPDATE public.recruiter_profiles
    SET verification_status = 'VERIFIED'
    WHERE user_id = v_other_rec;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, metadata)
    VALUES (v_admin, 'SERVICE_ROLE_TEST', 'audit_logs', '{"ok":true}'::jsonb);

    BEGIN
        UPDATE public.audit_logs SET action = 'TAMPERED' WHERE id = v_audit_id;
        RAISE EXCEPTION 'FAIL: service_role mutated audit_logs';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 4: Non-admin user receives 0 audit_logs, cannot write audit_logs,
    --         and outsider cannot probe blocks
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_outsider::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT count(*) INTO v_cnt FROM public.audit_logs;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Non-admin read audit_logs';
    END IF;

    BEGIN
        INSERT INTO public.audit_logs (actor_user_id, action, entity_type)
        VALUES (v_outsider, 'FORGED_AUDIT', 'audit_logs');
        RAISE EXCEPTION 'FAIL: Ordinary user inserted audit_log';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        UPDATE public.audit_logs SET action = 'FORGED' WHERE id = v_audit_id;
        RAISE EXCEPTION 'FAIL: Ordinary user updated audit_log';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        PERFORM public.is_users_blocked(v_worker, v_recruiter);
        RAISE EXCEPTION 'FAIL: Uninvolved outsider probed block relationship';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 5: Application hardening + Mutual block enforcement + Conversation/Message read preservation
    -- ------------------------------------------------------------------------
    -- Valid conversation & message before block
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO public.conversations (id, job_id, worker_id, recruiter_id)
    VALUES (v_conv_id, v_job_open, v_worker, v_recruiter);

    INSERT INTO public.messages (conversation_id, sender_id, message_content)
    VALUES (v_conv_id, v_worker, 'Pre-block hello');

    -- Negative application checks (expired, filled, draft, missing mandatory resume)
    BEGIN
        INSERT INTO public.applications (job_id, worker_id) VALUES (v_job_expired, v_worker);
        RAISE EXCEPTION 'FAIL: Applied to expired job';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        INSERT INTO public.applications (job_id, worker_id) VALUES (v_job_filled, v_worker);
        RAISE EXCEPTION 'FAIL: Applied to filled job';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        INSERT INTO public.applications (job_id, worker_id) VALUES (v_job_draft, v_worker);
        RAISE EXCEPTION 'FAIL: Applied to DRAFT job';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        INSERT INTO public.applications (job_id, worker_id) VALUES (v_job_mand_res, v_worker);
        RAISE EXCEPTION 'FAIL: Applied to MANDATORY resume job without resume_id';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Valid application succeeds
    INSERT INTO public.applications (id, job_id, worker_id, resume_id)
    VALUES (v_app_valid, v_job_open, v_worker, v_resume_worker);

    -- Worker CANNOT create interview
    BEGIN
        INSERT INTO public.interviews (application_id, scheduled_at, interview_mode)
        VALUES (v_app_valid, NOW() + interval '2 days', 'ONLINE');
        RAISE EXCEPTION 'FAIL: Worker created interview directly';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- Other recruiter CANNOT create or update interview for v_recruiter's job
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_other_rec::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        INSERT INTO public.interviews (application_id, scheduled_at, interview_mode)
        VALUES (v_app_valid, NOW() + interval '2 days', 'ONLINE');
        RAISE EXCEPTION 'FAIL: Unrelated recruiter created interview';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- Owning recruiter CAN create and update interview
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO public.interviews (id, application_id, scheduled_at, interview_mode)
    VALUES (v_int_id, v_app_valid, NOW() + interval '2 days', 'ONLINE');

    UPDATE public.interviews SET status = 'RESCHEDULED' WHERE id = v_int_id;

    -- Confirm other recruiter also gets 0 rows / no permission updating v_int_id
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_other_rec::text)::text, true);
    SET LOCAL ROLE authenticated;

    UPDATE public.interviews SET status = 'CANCELLED' WHERE id = v_int_id;
    RESET ROLE;
    IF (SELECT status FROM public.interviews WHERE id = v_int_id) <> 'RESCHEDULED' THEN
        RAISE EXCEPTION 'FAIL: Unrelated recruiter updated interview';
    END IF;

    -- Recruiter blocks worker -> both see is_users_blocked = TRUE, new conversations/messages fail
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO public.user_blocks (blocker_id, blocked_user_id, reason)
    VALUES (v_recruiter, v_worker, 'Test block');

    IF NOT public.is_users_blocked(v_worker, v_recruiter) THEN
        RAISE EXCEPTION 'FAIL: Recruiter could not verify mutual block';
    END IF;

    BEGIN
        INSERT INTO public.messages (conversation_id, sender_id, message_content)
        VALUES (v_conv_id, v_recruiter, 'Blocked msg');
        RAISE EXCEPTION 'FAIL: Message allowed across mutual block';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        INSERT INTO public.conversations (job_id, worker_id, recruiter_id)
        VALUES (v_job_mand_res, v_worker, v_recruiter);
        RAISE EXCEPTION 'FAIL: Conversation allowed across mutual block';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    IF NOT public.is_users_blocked(v_worker, v_recruiter) THEN
        RAISE EXCEPTION 'FAIL: Worker could not verify mutual block';
    END IF;

    -- Existing conversation & message history stays readable
    SELECT count(*) INTO v_cnt FROM public.conversations WHERE id = v_conv_id;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Pre-block conversation unreadable';
    END IF;
    SELECT count(*) INTO v_cnt FROM public.messages WHERE conversation_id = v_conv_id;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Pre-block message history unreadable';
    END IF;

    -- Blocked worker CANNOT apply to another open job from v_recruiter
    BEGIN
        INSERT INTO public.applications (job_id, worker_id, resume_id)
        VALUES (v_job_mand_res, v_worker, v_resume_worker);
        RAISE EXCEPTION 'FAIL: Blocked worker applied to recruiter job';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Invalid self-report rejected (blocked by both RLS WITH CHECK 42501 and CHECK 23514)
    BEGIN
        INSERT INTO public.job_reports (reporter_id, reported_user_id, reason)
        VALUES (v_worker, v_worker, 'Self test');
        RAISE EXCEPTION 'FAIL: Self-report allowed';
    EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL;
    END;

    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '', true);
    RAISE NOTICE 'ALL MIGRATION 017 RUNTIME SECURITY TESTS PASSED.';
END $$;

ROLLBACK;
