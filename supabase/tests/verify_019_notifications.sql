-- ============================================================================
-- WORKSPHERE: Runtime Verification & Negative Security Test Suite for 019
-- Run inside a staging Postgres / Supabase SQL session with postgres
-- privileges inside a transaction; ends with ROLLBACK leaving zero test rows.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- A. Structural Prechecks
-- ----------------------------------------------------------------------------
DO $$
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
        RAISE EXCEPTION 'FAIL: New category columns missing on public.notification_preferences';
    END IF;

    IF to_regprocedure('public.notify_matching_workers_for_job(uuid)') IS NULL
       OR to_regprocedure('public.is_notification_enabled_for_user(uuid,text)') IS NULL
       OR to_regprocedure('public.protect_notifications_immutability()') IS NULL THEN
        RAISE EXCEPTION 'FAIL: Required Migration 019 functions missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'notifications'
          AND indexname = 'uq_notifications_job_match_once'
    ) THEN
        RAISE EXCEPTION 'FAIL: Duplicate prevention index uq_notifications_job_match_once missing';
    END IF;

    IF has_function_privilege('anon', 'public.notify_matching_workers_for_job(uuid)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.is_notification_enabled_for_user(uuid,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon unexpectedly has EXECUTE on 019 notification functions';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- B. Functional, Matching & Negative Security Tests (Rolled Back Automatically)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_recruiter UUID := '22222222-2222-4222-8222-000000000001';
    v_matched UUID := '11111111-1111-4111-8111-000000000001';
    v_unrelated UUID := '11111111-1111-4111-8111-000000000002';
    v_disabled_pref UUID := '11111111-1111-4111-8111-000000000003';
    v_blocked UUID := '11111111-1111-4111-8111-000000000004';
    v_banned UUID := '11111111-1111-4111-8111-000000000005';
    v_unavailable UUID := '11111111-1111-4111-8111-000000000006';

    v_skill_driver UUID := gen_random_uuid();
    v_skill_it UUID := gen_random_uuid();
    v_cat_transport UUID := gen_random_uuid();
    v_int_transport UUID := gen_random_uuid();
    v_int_it UUID := gen_random_uuid();
    v_job_id UUID := gen_random_uuid();
    v_urgent_job_id UUID := gen_random_uuid();
    v_conv_id UUID := gen_random_uuid();
    v_notif_id UUID;
    v_cnt INTEGER;
    v_upd_cnt INTEGER;
BEGIN
    INSERT INTO auth.users (id, email, banned_until)
    VALUES
        (v_recruiter, 'rec-019@example.invalid', NULL),
        (v_matched, 'matched-019@example.invalid', NULL),
        (v_unrelated, 'unrelated-019@example.invalid', NULL),
        (v_disabled_pref, 'disabled-019@example.invalid', NULL),
        (v_blocked, 'blocked-019@example.invalid', NULL),
        (v_banned, 'banned-019@example.invalid', NOW() + interval '30 days'),
        (v_unavailable, 'unavail-019@example.invalid', NULL)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, country_code)
    VALUES
        (v_recruiter, 'Recruiter 019', 'IN'),
        (v_matched, 'Matched Worker', 'IN'),
        (v_unrelated, 'Unrelated Worker', 'US'),
        (v_disabled_pref, 'Disabled Pref Worker', 'IN'),
        (v_blocked, 'Blocked Worker', 'IN'),
        (v_banned, 'Banned Worker', 'IN'),
        (v_unavailable, 'Unavailable Worker', 'IN')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role)
    VALUES
        (v_recruiter, 'RECRUITER'),
        (v_recruiter, 'JOB_SEEKER'),
        (v_matched, 'JOB_SEEKER'),
        (v_unrelated, 'JOB_SEEKER'),
        (v_disabled_pref, 'JOB_SEEKER'),
        (v_blocked, 'JOB_SEEKER'),
        (v_banned, 'JOB_SEEKER'),
        (v_unavailable, 'JOB_SEEKER')
    ON CONFLICT (user_id, role) DO NOTHING;

    INSERT INTO public.skills (id, name, category)
    VALUES
        (v_skill_driver, 'Commercial Driving 019', 'Transport'),
        (v_skill_it, 'Cloud Architecture 019', 'IT');

    INSERT INTO public.interests (id, name, category)
    VALUES
        (v_int_transport, 'Delivery & Logistics 019', 'Transport'),
        (v_int_it, 'Software Engineering 019', 'IT');

    INSERT INTO public.job_categories (id, name, description)
    VALUES (v_cat_transport, 'Transport & Logistics 019', 'Commercial driving and delivery');

    INSERT INTO public.worker_profiles (user_id, preferred_job_types, preferred_country, preferred_city, willing_to_relocate)
    VALUES
        (v_recruiter, ARRAY['FULL_TIME'], 'IN', 'Hyderabad', FALSE),
        (v_matched, ARRAY['FULL_TIME', 'PART_TIME'], 'IN', 'Hyderabad', FALSE),
        (v_unrelated, ARRAY['CONTRACT'], 'US', 'Austin', FALSE),
        (v_disabled_pref, ARRAY['FULL_TIME'], 'IN', 'Hyderabad', FALSE),
        (v_blocked, ARRAY['FULL_TIME'], 'IN', 'Hyderabad', FALSE),
        (v_banned, ARRAY['FULL_TIME'], 'IN', 'Hyderabad', FALSE),
        (v_unavailable, ARRAY['FULL_TIME'], 'IN', 'Hyderabad', FALSE);

    -- Give matched, disabled_pref, blocked, banned, unavailable identical matching skill
    INSERT INTO public.user_skills (user_id, skill_id, skill_level)
    VALUES
        (v_recruiter, v_skill_driver, 'EXPERT'),
        (v_matched, v_skill_driver, 'ADVANCED'),
        (v_disabled_pref, v_skill_driver, 'ADVANCED'),
        (v_blocked, v_skill_driver, 'ADVANCED'),
        (v_banned, v_skill_driver, 'ADVANCED'),
        (v_unavailable, v_skill_driver, 'ADVANCED'),
        (v_unrelated, v_skill_it, 'EXPERT');

    INSERT INTO public.user_interests (user_id, interest_id)
    VALUES
        (v_matched, v_int_transport),
        (v_unrelated, v_int_it);

    INSERT INTO public.worker_availability (worker_id, availability_status)
    VALUES (v_unavailable, 'TEMPORARILY_UNAVAILABLE');

    INSERT INTO public.user_blocks (blocker_id, blocked_user_id, reason)
    VALUES (v_blocked, v_recruiter, 'Block test');

    INSERT INTO public.notification_preferences (
        user_id, matching_jobs_enabled, urgent_jobs_enabled, message_alerts_enabled, frequency
    )
    VALUES
        (v_disabled_pref, FALSE, FALSE, FALSE, 'INSTANT'),
        (v_matched, TRUE, FALSE, TRUE, 'INSTANT');

    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

    -- ------------------------------------------------------------------------
    -- TEST 1: DRAFT job emits 0 notifications
    -- ------------------------------------------------------------------------
    INSERT INTO public.jobs (
        id, recruiter_id, category_id, title, description, vacancies, status,
        employment_type, work_mode, country_code, city, urgent
    )
    VALUES (
        v_job_id, v_recruiter, v_cat_transport, 'Fleet Driver 019', 'Route deliveries',
        2, 'DRAFT', 'FULL_TIME', 'ONSITE', 'IN', 'Hyderabad', FALSE
    );

    INSERT INTO public.job_skills (job_id, skill_id, is_required)
    VALUES (v_job_id, v_skill_driver, TRUE);

    SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE related_job_id = v_job_id;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: DRAFT job generated % notifications', v_cnt;
    END IF;

    -- ------------------------------------------------------------------------
    -- TEST 2: Publishing triggers automatic matching notifications ONLY for
    --         eligible matched_worker (excludes self, unrelated, disabled,
    --         blocked, banned, unavailable)
    -- ------------------------------------------------------------------------
    UPDATE public.jobs
    SET status = 'PUBLISHED',
        published_at = NOW()
    WHERE id = v_job_id;

    SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE related_job_id = v_job_id;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Expected exactly 1 matching notification, got %', v_cnt;
    END IF;

    SELECT id INTO v_notif_id
    FROM public.notifications
    WHERE related_job_id = v_job_id
      AND user_id = v_matched
      AND notification_type = 'NEW_MATCHING_JOB';

    IF v_notif_id IS NULL THEN
        RAISE EXCEPTION 'FAIL: Eligible matched worker did not receive NEW_MATCHING_JOB';
    END IF;

    -- ------------------------------------------------------------------------
    -- TEST 3: Job edit, pause/republish, and duplicate dispatch emit 0 repeats
    -- ------------------------------------------------------------------------
    UPDATE public.jobs SET title = 'Fleet Driver 019 Updated' WHERE id = v_job_id;
    UPDATE public.jobs SET status = 'PAUSED' WHERE id = v_job_id;
    UPDATE public.jobs SET status = 'PUBLISHED' WHERE id = v_job_id;
    PERFORM public.notify_matching_workers_for_job(v_job_id);

    SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE related_job_id = v_job_id;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Duplicate notifications created on edit/republish (got %)', v_cnt;
    END IF;

    -- ------------------------------------------------------------------------
    -- TEST 4: Urgent job respects urgent_jobs_enabled = FALSE on v_matched
    -- ------------------------------------------------------------------------
    INSERT INTO public.jobs (
        id, recruiter_id, category_id, title, description, vacancies, status,
        published_at, employment_type, work_mode, country_code, city, urgent
    )
    VALUES (
        v_urgent_job_id, v_recruiter, v_cat_transport, 'Urgent Van Driver 019', 'Same day start',
        1, 'PUBLISHED', NOW(), 'FULL_TIME', 'ONSITE', 'IN', 'Hyderabad', TRUE
    );

    SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE related_job_id = v_urgent_job_id;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Disabled urgent_jobs_enabled still received urgent notification';
    END IF;

    -- ------------------------------------------------------------------------
    -- TEST 5: Notification RLS & content immutability enforcement
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_unrelated::text)::text, true);
    SET LOCAL ROLE authenticated;

    -- Unrelated worker cannot read or mark matched worker's notification read
    SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE id = v_notif_id;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Another user read matched worker notification';
    END IF;

    UPDATE public.notifications SET is_read = TRUE WHERE id = v_notif_id;
    GET DIAGNOSTICS v_upd_cnt = ROW_COUNT;
    IF v_upd_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Another user marked matched worker notification read';
    END IF;

    -- Unrelated worker cannot probe matched worker preferences or dispatch job notifications
    BEGIN
        PERFORM public.is_notification_enabled_for_user(v_matched, 'NEW_MESSAGE');
        RAISE EXCEPTION 'FAIL: Cross-user preference lookup succeeded';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        PERFORM public.notify_matching_workers_for_job(v_job_id);
        RAISE EXCEPTION 'FAIL: Non-owner invoked notify_matching_workers_for_job';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- Owner CANNOT tamper with notification content/ownership, CAN mark is_read = TRUE
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_matched::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        UPDATE public.notifications SET title = 'Tampered Title' WHERE id = v_notif_id;
        RAISE EXCEPTION 'FAIL: User modified notification title';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    UPDATE public.notifications SET is_read = TRUE WHERE id = v_notif_id;
    GET DIAGNOSTICS v_upd_cnt = ROW_COUNT;
    IF v_upd_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Notification owner failed to mark notification read';
    END IF;

    -- Direct INSERT into notifications fails for authenticated users
    BEGIN
        INSERT INTO public.notifications (user_id, notification_type, title, message)
        VALUES (v_matched, 'SYSTEM', 'Spoofed', 'Self inserted');
        RAISE EXCEPTION 'FAIL: Authenticated user inserted notification directly';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 6: New message trigger omits raw message text from preview
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.conversations (id, job_id, worker_id, recruiter_id)
    VALUES (v_conv_id, v_job_id, v_matched, v_recruiter);

    INSERT INTO public.messages (conversation_id, sender_id, message_content)
    VALUES (v_conv_id, v_recruiter, 'TOP_SECRET_PHONE_9999999999');

    SELECT COUNT(*) INTO v_cnt
    FROM public.notifications
    WHERE user_id = v_matched
      AND notification_type = 'NEW_MESSAGE'
      AND message NOT LIKE '%TOP_SECRET_PHONE%';

    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: New message notification missing or leaked message body';
    END IF;
END $$;

ROLLBACK;
