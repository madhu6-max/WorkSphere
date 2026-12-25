-- ============================================================================
-- WORKSPHERE
-- Verification Script for Proposed Migration 022
-- Safe transactional test block (rolls back every synthetic change at the end).
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_recruiter_id UUID := gen_random_uuid();
    v_outsider_id UUID := gen_random_uuid();
    v_blocked BOOLEAN := FALSE;
BEGIN
    -- Create synthetic users for isolated RLS & trigger testing
    INSERT INTO auth.users (id, email)
    VALUES
        (v_recruiter_id, 'phase3_recruiter_' || v_recruiter_id || '@example.test'),
        (v_outsider_id, 'phase3_outsider_' || v_outsider_id || '@example.test');

    INSERT INTO public.user_roles (user_id, role)
    VALUES (v_recruiter_id, 'RECRUITER')
    ON CONFLICT DO NOTHING;

    INSERT INTO public.recruiter_profiles (user_id, recruiter_type, verification_status)
    VALUES (v_recruiter_id, 'BUSINESS', 'UNVERIFIED')
    ON CONFLICT (user_id) DO NOTHING;

    -- 1. Incomplete verification must fail is_recruiter_fully_verified and block job insert
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_recruiter_id::text, TRUE);

    IF public.is_recruiter_fully_verified(v_recruiter_id) THEN
        RAISE EXCEPTION 'Expected unverified recruiter to fail verification check';
    END IF;

    BEGIN
        INSERT INTO public.jobs (recruiter_id, title, description, status)
        VALUES (v_recruiter_id, 'Blocked Unverified Job', 'Should fail trigger', 'PUBLISHED');
        RAISE EXCEPTION 'Expected unverified recruiter job insert to fail';
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := TRUE;
    END;

    IF NOT v_blocked THEN
        RAISE EXCEPTION 'Job creation bypass succeeded unexpectedly';
    END IF;

    -- 2. Partial (Level 1 & Level 2 verified, Level 3 pending) must still block job insert
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    INSERT INTO public.verification_records (user_id, verification_type, verification_level, verification_status, verified_at)
    VALUES
        (v_recruiter_id, 'RECRUITER_LEVEL_1_IDENTITY', 1, 'VERIFIED', NOW()),
        (v_recruiter_id, 'RECRUITER_LEVEL_2_COMPANY', 2, 'VERIFIED', NOW()),
        (v_recruiter_id, 'RECRUITER_LEVEL_3_PHYSICAL', 3, 'PENDING', NULL);

    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_recruiter_id::text, TRUE);

    IF public.is_recruiter_fully_verified(v_recruiter_id) THEN
        RAISE EXCEPTION 'Expected partial 2/3 levels to return FALSE';
    END IF;

    -- 3. All 3 levels active & unexpired VERIFIED + recruiter_profiles.verification_status = VERIFIED unlocks job insert
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    UPDATE public.verification_records
    SET verification_status = 'VERIFIED',
        verified_at = NOW(),
        expires_at = NOW() + INTERVAL '365 days'
    WHERE user_id = v_recruiter_id
      AND verification_type = 'RECRUITER_LEVEL_3_PHYSICAL';

    UPDATE public.recruiter_profiles
    SET verification_status = 'VERIFIED'
    WHERE user_id = v_recruiter_id;

    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_recruiter_id::text, TRUE);

    IF NOT public.is_recruiter_fully_verified(v_recruiter_id) THEN
        RAISE EXCEPTION 'Expected 3-level verified recruiter to return TRUE';
    END IF;

    INSERT INTO public.jobs (recruiter_id, title, description, status)
    VALUES (v_recruiter_id, 'Verified Recruiter Opening', 'Allowed after 3 levels approved', 'PUBLISHED');

    -- 4. Expired Level 3 must immediately revoke is_recruiter_fully_verified AND block publishing/editing live jobs
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    UPDATE public.verification_records
    SET expires_at = NOW() - INTERVAL '1 day'
    WHERE user_id = v_recruiter_id
      AND verification_type = 'RECRUITER_LEVEL_3_PHYSICAL';

    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_recruiter_id::text, TRUE);

    IF public.is_recruiter_fully_verified(v_recruiter_id) THEN
        RAISE EXCEPTION 'Expected expired Level 3 record to fail verification check';
    END IF;

    v_blocked := FALSE;
    BEGIN
        UPDATE public.jobs
        SET title = 'Tampered Published Job After Expiry'
        WHERE recruiter_id = v_recruiter_id
          AND status = 'PUBLISHED';
        RAISE EXCEPTION 'Expected expired recruiter edit of PUBLISHED job to fail';
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'Expired recruiter modified PUBLISHED job unexpectedly';
    END IF;

    -- Expired recruiter CAN pause their own live job, then cannot republish it from PAUSED -> PUBLISHED
    UPDATE public.jobs
    SET status = 'PAUSED'
    WHERE recruiter_id = v_recruiter_id
      AND status = 'PUBLISHED';

    v_blocked := FALSE;
    BEGIN
        UPDATE public.jobs
        SET status = 'PUBLISHED'
        WHERE recruiter_id = v_recruiter_id
          AND status = 'PAUSED';
        RAISE EXCEPTION 'Expected expired recruiter PAUSED -> PUBLISHED transition to fail';
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'Expired recruiter republished paused job unexpectedly';
    END IF;

    -- 5. Rejected level & missing RECRUITER role must both fail verification check
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    UPDATE public.verification_records
    SET expires_at = NOW() + INTERVAL '365 days',
        verification_status = 'REJECTED',
        rejection_reason = 'Office video unclear'
    WHERE user_id = v_recruiter_id
      AND verification_type = 'RECRUITER_LEVEL_3_PHYSICAL';

    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_recruiter_id::text, TRUE);

    IF public.is_recruiter_fully_verified(v_recruiter_id) THEN
        RAISE EXCEPTION 'Expected REJECTED Level 3 record to return FALSE';
    END IF;

    -- Restore VERIFIED Level 3 then remove RECRUITER role to test user_roles enforcement
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    UPDATE public.verification_records
    SET verification_status = 'VERIFIED',
        rejection_reason = NULL
    WHERE user_id = v_recruiter_id
      AND verification_type = 'RECRUITER_LEVEL_3_PHYSICAL';

    DELETE FROM public.user_roles
    WHERE user_id = v_recruiter_id
      AND role = 'RECRUITER';

    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_recruiter_id::text, TRUE);

    IF public.is_recruiter_fully_verified(v_recruiter_id) THEN
        RAISE EXCEPTION 'Expected account without RECRUITER role to return FALSE';
    END IF;

    -- Restore RECRUITER role and test 006 worker cancel_unjoined_employment compatibility
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    INSERT INTO public.user_roles (user_id, role)
    VALUES (v_recruiter_id, 'RECRUITER')
    ON CONFLICT DO NOTHING;

    UPDATE public.jobs
    SET status = 'FILLED',
        vacancies = 1,
        filled_vacancies = 1
    WHERE recruiter_id = v_recruiter_id
      AND status = 'PAUSED';

    -- Simulate Migration 006 cancel_unjoined_employment while JWT caller is the WORKER (v_outsider_id)
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_outsider_id::text, TRUE);

    UPDATE public.jobs
    SET filled_vacancies = 0,
        status = 'PUBLISHED'
    WHERE recruiter_id = v_recruiter_id
      AND status = 'FILLED';

    -- Also test 006 fallback to PAUSED when verification later expired
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    UPDATE public.jobs
    SET status = 'FILLED',
        filled_vacancies = 1
    WHERE recruiter_id = v_recruiter_id
      AND status = 'PUBLISHED';

    UPDATE public.verification_records
    SET expires_at = NOW() - INTERVAL '1 day'
    WHERE user_id = v_recruiter_id
      AND verification_type = 'RECRUITER_LEVEL_3_PHYSICAL';

    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_outsider_id::text, TRUE);

    UPDATE public.jobs
    SET filled_vacancies = 0,
        status = 'PUBLISHED'
    WHERE recruiter_id = v_recruiter_id
      AND status = 'FILLED';

    IF NOT EXISTS (
        SELECT 1 FROM public.jobs
        WHERE recruiter_id = v_recruiter_id
          AND status = 'PAUSED'
          AND filled_vacancies = 0
    ) THEN
        RAISE EXCEPTION 'Expected expired recruiter job re-open via 006 to pause safely instead of publishing';
    END IF;

    -- 6. Level 1 raw KYC PII & forged live providerMode must be rejected by CHECK constraints
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);

    v_blocked := FALSE;
    BEGIN
        INSERT INTO public.verification_records (
            user_id, verification_type, verification_level, verification_status, submission_payload
        )
        VALUES (
            v_outsider_id,
            'RECRUITER_LEVEL_1_IDENTITY',
            1,
            'PENDING',
            '{"providerMode":"UIDAI_LIVE","aadhaarProviderStatus":"VERIFIED"}'::jsonb
        );
    EXCEPTION WHEN check_violation THEN
        v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'Expected forged non-MOCK Level 1 providerMode to raise check_violation';
    END IF;

    -- 7. Outsider cannot probe another user's verification status
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claim.sub', v_outsider_id::text, TRUE);
    v_blocked := FALSE;
    BEGIN
        PERFORM public.is_recruiter_fully_verified(v_recruiter_id);
    EXCEPTION WHEN insufficient_privilege THEN
        v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RAISE EXCEPTION 'Expected outsider probe to raise insufficient_privilege';
    END IF;
END;
$$;

ROLLBACK;
