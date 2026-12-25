-- ============================================================================
-- WORKSPHERE: Runtime Verification & Negative Security Test Suite for 018
-- Note: Run inside a staging Postgres / Supabase SQL session with postgres
-- privileges inside a transaction; ends with ROLLBACK leaving zero test rows.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- A. Structural Prechecks (RPCs, Grants, Trigger, Columns, Policy)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regprocedure('public.withdraw_application(uuid)') IS NULL
       OR to_regprocedure('public.update_application_status(uuid,text,text)') IS NULL
       OR to_regprocedure('public.mark_conversation_messages_read(uuid)') IS NULL
       OR to_regprocedure('public.withdraw_employment_dispute(uuid,text)') IS NULL
       OR to_regprocedure('public.enforce_interview_integrity()') IS NULL THEN
        RAISE EXCEPTION 'FAIL: One or more Migration 018 functions are missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'interviews'
          AND column_name = 'updated_at'
    ) THEN
        RAISE EXCEPTION 'FAIL: public.interviews.updated_at column is missing';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_trigger
        WHERE NOT tgisinternal
          AND tgname = 'trg_enforce_interview_integrity'
    ) THEN
        RAISE EXCEPTION 'FAIL: trg_enforce_interview_integrity trigger missing on public.interviews';
    END IF;

    IF has_function_privilege('anon', 'public.withdraw_application(uuid)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.update_application_status(uuid,text,text)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.mark_conversation_messages_read(uuid)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.withdraw_employment_dispute(uuid,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: anon role unexpectedly has EXECUTE privilege on 018 workflow RPCs';
    END IF;

    IF NOT has_function_privilege('authenticated', 'public.withdraw_application(uuid)', 'EXECUTE')
       OR NOT has_function_privilege('authenticated', 'public.update_application_status(uuid,text,text)', 'EXECUTE')
       OR NOT has_function_privilege('authenticated', 'public.mark_conversation_messages_read(uuid)', 'EXECUTE')
       OR NOT has_function_privilege('authenticated', 'public.withdraw_employment_dispute(uuid,text)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL: authenticated role lacks EXECUTE privilege on 018 workflow RPCs';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- B. Functional & Negative Security Verification (Rolled Back Automatically)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_worker UUID := '11111111-1111-4111-8111-111111111111';
    v_worker2 UUID := '11111111-1111-4111-8111-222222222222';
    v_recruiter UUID := '22222222-2222-4222-8222-111111111111';
    v_other_rec UUID := '22222222-2222-4222-8222-222222222222';
    v_outsider UUID := '44444444-4444-4444-8444-444444444444';

    v_job_id UUID := gen_random_uuid();
    v_other_job_id UUID := gen_random_uuid();
    v_app1_id UUID := gen_random_uuid();
    v_app2_id UUID := gen_random_uuid();
    v_app_accepted_id UUID := gen_random_uuid();
    v_emp_confirmed_id UUID := gen_random_uuid();
    v_emp_active_id UUID := gen_random_uuid();
    v_int_id UUID := gen_random_uuid();
    v_conv_id UUID := gen_random_uuid();
    v_msg_w_id UUID := gen_random_uuid();
    v_msg_r_id UUID := gen_random_uuid();
    v_dispute_id UUID := gen_random_uuid();

    v_res_app public.applications%ROWTYPE;
    v_read_cnt INTEGER;
    v_upd_cnt INTEGER;
    v_int_status TEXT;
BEGIN
    INSERT INTO auth.users (id, email)
    VALUES
        (v_worker, 'worker1-018@example.invalid'),
        (v_worker2, 'worker2-018@example.invalid'),
        (v_recruiter, 'rec1-018@example.invalid'),
        (v_other_rec, 'rec2-018@example.invalid'),
        (v_outsider, 'outsider-018@example.invalid')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name)
    VALUES
        (v_worker, 'Worker One'),
        (v_worker2, 'Worker Two'),
        (v_recruiter, 'Recruiter One'),
        (v_other_rec, 'Recruiter Two'),
        (v_outsider, 'Outsider User')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role)
    VALUES
        (v_worker, 'JOB_SEEKER'),
        (v_worker2, 'JOB_SEEKER'),
        (v_recruiter, 'RECRUITER'),
        (v_other_rec, 'RECRUITER')
    ON CONFLICT (user_id, role) DO NOTHING;

    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

    INSERT INTO public.jobs (id, recruiter_id, title, description, vacancies, filled_vacancies, status, resume_requirement, expires_at)
    VALUES
        (v_job_id, v_recruiter, 'Site Supervisor 018', 'Supervise site shifts', 3, 1, 'PUBLISHED', 'OPTIONAL', NOW() + interval '14 days'),
        (v_other_job_id, v_other_rec, 'Warehouse Lead 018', 'Manage stock floor', 2, 0, 'PUBLISHED', 'OPTIONAL', NOW() + interval '14 days');

    INSERT INTO public.applications (id, job_id, worker_id, cover_message, status)
    VALUES
        (v_app1_id, v_job_id, v_worker, 'Experienced supervisor', 'APPLIED'),
        (v_app2_id, v_job_id, v_worker2, 'Available immediately', 'APPLIED'),
        (v_app_accepted_id, v_job_id, v_outsider, 'Confirmed hire', 'ACCEPTED');

    INSERT INTO public.employment_records (id, application_id, job_id, worker_id, recruiter_id, employment_status)
    VALUES
        (v_emp_confirmed_id, v_app_accepted_id, v_job_id, v_outsider, v_recruiter, 'CONFIRMED'),
        (v_emp_active_id, v_app2_id, v_job_id, v_worker2, v_recruiter, 'JOINED');

    INSERT INTO public.conversations (id, job_id, worker_id, recruiter_id)
    VALUES (v_conv_id, v_job_id, v_worker, v_recruiter);

    INSERT INTO public.messages (id, conversation_id, sender_id, message_content)
    VALUES
        (v_msg_w_id, v_conv_id, v_worker, 'Hello recruiter, checking status.'),
        (v_msg_r_id, v_conv_id, v_recruiter, 'Hi worker, let us schedule an interview.');

    INSERT INTO public.employment_disputes (id, employment_record_id, reporter_id, reported_user_id, category, title, description, status)
    VALUES (v_dispute_id, v_emp_active_id, v_worker2, v_recruiter, 'UNPAID_WAGES', 'Test Wage Delay', 'Testing reporter withdrawal workflow cleanly.', 'OPEN');

    -- ------------------------------------------------------------------------
    -- TEST 1: Owning recruiter can shortlist & advance to INTERVIEW, while
    --         unauthorized actors and invalid transitions are rejected
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_other_rec::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.update_application_status(v_app1_id, 'SHORTLISTED', 'Hijacked');
        RAISE EXCEPTION 'FAIL: Non-owning recruiter updated application status';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.update_application_status(v_app1_id, 'SHORTLISTED', 'Self promote');
        RAISE EXCEPTION 'FAIL: Worker called recruiter status update RPC';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Direct UPDATE on applications remains blocked
    UPDATE public.applications SET status = 'ACCEPTED' WHERE id = v_app1_id;
    GET DIAGNOSTICS v_upd_cnt = ROW_COUNT;
    IF v_upd_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Direct UPDATE on public.applications succeeded for worker';
    END IF;

    RESET ROLE;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT * INTO v_res_app FROM public.update_application_status(v_app1_id, 'SHORTLISTED', 'Strong background');
    IF v_res_app.status <> 'SHORTLISTED' OR v_res_app.recruiter_notes <> 'Strong background' OR v_res_app.cover_message <> 'Experienced supervisor' THEN
        RAISE EXCEPTION 'FAIL: Shortlist transition did not preserve candidate fields cleanly';
    END IF;

    SELECT * INTO v_res_app FROM public.update_application_status(v_app1_id, 'INTERVIEW', NULL);
    IF v_res_app.status <> 'INTERVIEW' OR v_res_app.recruiter_notes <> 'Strong background' THEN
        RAISE EXCEPTION 'FAIL: INTERVIEW transition lost existing recruiter notes on NULL';
    END IF;

    BEGIN
        PERFORM public.update_application_status(v_app1_id, 'ACCEPTED', 'Bypass offer');
        RAISE EXCEPTION 'FAIL: Recruiter bypassed create_hiring_offer for ACCEPTED status';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    BEGIN
        PERFORM public.update_application_status(v_app1_id, 'SHORTLISTED', 'Backward move');
        RAISE EXCEPTION 'FAIL: Application moved backward from INTERVIEW to SHORTLISTED';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    -- ------------------------------------------------------------------------
    -- TEST 2: Interviews schedule, reschedule (auto RESCHEDULED), worker guard
    -- ------------------------------------------------------------------------
    INSERT INTO public.interviews (id, application_id, scheduled_at, time_zone, interview_mode, meeting_link, notes, status)
    VALUES (v_int_id, v_app1_id, NOW() + interval '2 days', 'Asia/Kolkata', 'ONLINE', 'https://meet.example.com/018', 'Initial round', 'SCHEDULED');

    UPDATE public.interviews
    SET scheduled_at = NOW() + interval '3 days',
        notes = 'Moved to next afternoon'
    WHERE id = v_int_id;

    SELECT status INTO v_int_status FROM public.interviews WHERE id = v_int_id;
    IF v_int_status <> 'RESCHEDULED' THEN
        RAISE EXCEPTION 'FAIL: Changing interview scheduled_at did not set RESCHEDULED (got %)', v_int_status;
    END IF;

    BEGIN
        UPDATE public.interviews SET application_id = v_app2_id WHERE id = v_int_id;
        RAISE EXCEPTION 'FAIL: Interview application_id was mutated';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- Worker cannot update or cancel recruiter's interview
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    UPDATE public.interviews SET status = 'CANCELLED' WHERE id = v_int_id;
    GET DIAGNOSTICS v_upd_cnt = ROW_COUNT;
    IF v_upd_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Worker updated interview directly';
    END IF;

    -- ------------------------------------------------------------------------
    -- TEST 3: Worker withdraws active application (auto-cancels interview),
    --         cannot withdraw ACCEPTED/CONFIRMED offer directly
    -- ------------------------------------------------------------------------
    SELECT * INTO v_res_app FROM public.withdraw_application(v_app1_id);
    IF v_res_app.status <> 'WITHDRAWN' THEN
        RAISE EXCEPTION 'FAIL: Worker withdraw_application did not set WITHDRAWN';
    END IF;

    SELECT status INTO v_int_status FROM public.interviews WHERE id = v_int_id;
    IF v_int_status <> 'CANCELLED' THEN
        RAISE EXCEPTION 'FAIL: Withdrawing application did not cancel active interview';
    END IF;

    RESET ROLE;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_outsider::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.withdraw_application(v_app_accepted_id);
        RAISE EXCEPTION 'FAIL: Confirmed offer application withdrawn via withdraw_application instead of cancel_unjoined_employment';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    RESET ROLE;

    -- Recruiter cannot reopen interview for withdrawn application
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        UPDATE public.interviews
        SET status = 'SCHEDULED', scheduled_at = NOW() + interval '5 days'
        WHERE id = v_int_id;
        RAISE EXCEPTION 'FAIL: Cancelled interview was reopened';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 4: Messaging read receipts (recipient only, preserves content)
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_outsider::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.mark_conversation_messages_read(v_conv_id);
        RAISE EXCEPTION 'FAIL: Non-participant marked conversation read';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- Worker marks recruiter message read; worker's own sent message stays unread
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT public.mark_conversation_messages_read(v_conv_id) INTO v_read_cnt;
    IF v_read_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Expected 1 incoming message marked read, got %', v_read_cnt;
    END IF;

    IF (SELECT read_at FROM public.messages WHERE id = v_msg_r_id) IS NULL THEN
        RAISE EXCEPTION 'FAIL: Incoming recruiter message read_at was not set';
    END IF;

    IF (SELECT read_at FROM public.messages WHERE id = v_msg_w_id) IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: Worker self-marked own outgoing message as read';
    END IF;

    -- Direct message content update blocked
    UPDATE public.messages SET message_content = 'Tampered' WHERE id = v_msg_w_id;
    GET DIAGNOSTICS v_upd_cnt = ROW_COUNT;
    IF v_upd_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Direct UPDATE on public.messages succeeded';
    END IF;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 5: Employment dispute withdrawal & hardened moderation_appeals RLS
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.withdraw_employment_dispute(v_dispute_id, 'Reported user cannot withdraw');
        RAISE EXCEPTION 'FAIL: Reported user withdrew reporter dispute';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker2::text)::text, true);
    SET LOCAL ROLE authenticated;

    PERFORM public.withdraw_employment_dispute(v_dispute_id, 'Resolved directly with employer');
    IF (SELECT status FROM public.employment_disputes WHERE id = v_dispute_id) <> 'WITHDRAWN' THEN
        RAISE EXCEPTION 'FAIL: Dispute did not transition to WITHDRAWN';
    END IF;

    BEGIN
        PERFORM public.withdraw_employment_dispute(v_dispute_id, 'Double withdraw');
        RAISE EXCEPTION 'FAIL: Withdrawn dispute was withdrawn a second time';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    -- Forged moderation appeal rejected by hardened WITH CHECK
    BEGIN
        INSERT INTO public.moderation_appeals (user_id, job_id, reason, details, status, admin_notes)
        VALUES (v_worker2, v_job_id, 'Forged', 'Should fail because status is APPROVED', 'APPROVED', 'Fake admin approval');
        RAISE EXCEPTION 'FAIL: User inserted forged APPROVED moderation_appeal';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 6: Mutual block blocks create_hiring_offer & Admin cannot self-resolve dispute
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.user_roles (user_id, role)
    VALUES (v_recruiter, 'ADMIN')
    ON CONFLICT (user_id, role) DO NOTHING;

    UPDATE public.applications SET status = 'SHORTLISTED' WHERE id = v_app2_id;
    INSERT INTO public.user_blocks (blocker_id, blocked_user_id)
    VALUES (v_recruiter, v_worker2)
    ON CONFLICT DO NOTHING;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.create_hiring_offer(v_app2_id, NULL);
        RAISE EXCEPTION 'FAIL: Recruiter created hiring offer despite mutual block';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- Re-open a fresh dispute involving v_recruiter (as ADMIN) and verify self-resolution fails
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    UPDATE public.employment_disputes SET status = 'OPEN' WHERE id = v_dispute_id;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.resolve_employment_dispute(v_dispute_id, 'RESOLVED', 'Self note', 'Self resolved');
        RAISE EXCEPTION 'FAIL: Admin resolved dispute in which they are a party';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;
END $$;

ROLLBACK;
