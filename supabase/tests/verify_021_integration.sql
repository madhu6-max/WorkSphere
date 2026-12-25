-- ============================================================================
-- WORKSPHERE: Runtime Verification & Negative Security Test Suite for 021
-- Run inside a staging Postgres / Supabase SQL session with postgres
-- privileges inside a transaction; ends with ROLLBACK leaving zero test rows.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_worker UUID := '11111111-1111-4111-8111-000000000021';
    v_other_worker UUID := '11111111-1111-4111-8111-000000000022';
    v_recruiter UUID := '22222222-2222-4222-8222-000000000021';
    v_other_recruiter UUID := '22222222-2222-4222-8222-000000000022';
    v_admin UUID := '33333333-3333-4333-8333-000000000021';

    v_skill_id UUID := gen_random_uuid();
    v_interest_id UUID := gen_random_uuid();
    v_job_id UUID := gen_random_uuid();
    v_bad_job_id UUID := gen_random_uuid();
    v_withdrawn_job_id UUID := gen_random_uuid();
    v_app_id UUID := gen_random_uuid();
    v_withdrawn_app_id UUID := gen_random_uuid();
    v_tr_id UUID := gen_random_uuid();
    v_emp_id UUID := gen_random_uuid();
    v_support_id UUID := gen_random_uuid();

    v_applicant_json JSONB;
    v_recruiter_json JSONB;
    v_reconcile_json JSONB;
    v_claims_before TEXT;
    v_claims_after TEXT;
    v_notif_cnt INTEGER;
    v_cnt INTEGER;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'support_requests' AND rowsecurity
    ) THEN
        RAISE EXCEPTION 'FAIL: support_requests missing or RLS disabled';
    END IF;

    IF (SELECT default_timezone FROM public.countries WHERE country_code = 'IN') <> 'Asia/Kolkata'
       OR (SELECT default_timezone FROM public.countries WHERE country_code = 'US') IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL: Country default_timezone invariant failed (IN must be Asia/Kolkata, US must stay NULL)';
    END IF;

    INSERT INTO auth.users (id, email)
    VALUES
        (v_worker, 'w1-021@example.invalid'),
        (v_other_worker, 'w2-021@example.invalid'),
        (v_recruiter, 'r1-021@example.invalid'),
        (v_other_recruiter, 'r2-021@example.invalid'),
        (v_admin, 'a1-021@example.invalid')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, phone, country_code)
    VALUES
        (v_worker, 'Test Candidate 021', '+919999900000', 'IN'),
        (v_other_worker, 'Other Candidate', '+918888800000', 'IN'),
        (v_recruiter, 'Test Recruiter', '+917777700000', 'IN'),
        (v_other_recruiter, 'Other Recruiter', '+916666600000', 'IN'),
        (v_admin, 'Admin 021', NULL, 'IN')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role)
    VALUES
        (v_worker, 'JOB_SEEKER'),
        (v_other_worker, 'JOB_SEEKER'),
        (v_recruiter, 'RECRUITER'),
        (v_other_recruiter, 'RECRUITER'),
        (v_admin, 'ADMIN')
    ON CONFLICT (user_id, role) DO NOTHING;

    INSERT INTO public.skills (id, name, category) VALUES (v_skill_id, 'Solar Wiring 021', 'Technical');
    INSERT INTO public.interests (id, name, category) VALUES (v_interest_id, 'Clean Energy 021', 'Technical');
    INSERT INTO public.user_skills (user_id, skill_id, skill_level) VALUES (v_worker, v_skill_id, 'ADVANCED');
    INSERT INTO public.user_interests (user_id, interest_id) VALUES (v_worker, v_interest_id);
    INSERT INTO public.worker_profiles (user_id, bio, experience_years, preferred_city, preferred_country, availability_status)
    VALUES (v_worker, 'Licensed solar technician', 4, 'Hyderabad', 'IN', 'TEMPORARILY_UNAVAILABLE');

    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

    INSERT INTO public.recruiter_profiles (user_id, recruiter_type, business_name, description, country_code, city, verification_status)
    VALUES (v_recruiter, 'BUSINESS', 'SunGrid Pvt Ltd', 'Clean energy staffing', 'IN', 'Hyderabad', 'VERIFIED');

    INSERT INTO public.verification_records (user_id, verification_type, verification_status, notes, document_path)
    VALUES (v_recruiter, 'BUSINESS_REGISTRATION', 'VERIFIED', 'INTERNAL ADMIN SECRET NOTE', v_recruiter::text || '/secret/doc.pdf');

    INSERT INTO public.jobs (id, recruiter_id, title, description, vacancies, status, city, country_code)
    VALUES
        (v_job_id, v_recruiter, 'Solar Installer 021', 'Install rooftop arrays', 2, 'PUBLISHED', 'Hyderabad', 'IN'),
        (v_bad_job_id, v_recruiter, 'Faulty Job 021 FORCE_RECONCILE_ERROR_021', 'Simulated dispatch error', 1, 'PUBLISHED', 'Hyderabad', 'IN'),
        (v_withdrawn_job_id, v_recruiter, 'Withdrawn Role 021', 'Test withdrawn exclusion', 1, 'PUBLISHED', 'Hyderabad', 'IN');

    INSERT INTO public.job_skills (job_id, skill_id)
    VALUES
        (v_job_id, v_skill_id),
        (v_bad_job_id, v_skill_id);

    INSERT INTO public.applications (id, job_id, worker_id, status)
    VALUES
        (v_app_id, v_job_id, v_worker, 'APPLIED'),
        (v_withdrawn_app_id, v_withdrawn_job_id, v_other_worker, 'WITHDRAWN');

    INSERT INTO public.employment_records (id, application_id, job_id, worker_id, recruiter_id, employment_status)
    VALUES (v_emp_id, v_app_id, v_job_id, v_worker, v_recruiter, 'COMPLETED');

    INSERT INTO public.reviews (employment_record_id, reviewer_id, reviewee_id, rating, comment)
    VALUES (v_emp_id, v_worker, v_recruiter, 5, 'Fair wages paid on time.');

    INSERT INTO public.job_translations (id, job_id, language_tag, translated_title, translated_description)
    VALUES (v_tr_id, v_job_id, 'te', 'సోలార్ ఇన్‌స్టాలర్', 'రూఫ్‌టాప్ ప్యానెల్స్ అమర్చడం');

    -- Simulate one older permanently failing job (already failed 2 retry attempts)
    -- and one newer eligible job in audit_logs for priority & exhaustion tests
    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata, created_at)
    VALUES
        (v_recruiter, 'JOB_NOTIFICATION_DISPATCH_FAILED', 'jobs', v_bad_job_id, '{"error":"P0001"}'::jsonb, NOW() - interval '10 minutes'),
        (v_admin, 'JOB_NOTIFICATION_RECONCILE_FAILED', 'jobs', v_bad_job_id, '{"error":"P0001","attempt":1}'::jsonb, NOW() - interval '8 minutes'),
        (v_admin, 'JOB_NOTIFICATION_RECONCILE_FAILED', 'jobs', v_bad_job_id, '{"error":"P0001","attempt":2}'::jsonb, NOW() - interval '6 minutes'),
        (v_recruiter, 'JOB_NOTIFICATION_DISPATCH_FAILED', 'jobs', v_job_id, '{"error":"P0001"}'::jsonb, NOW() - interval '2 minutes');

    -- Temporary test trigger (rolled back at end of script) to induce failure ONLY on v_bad_job_id
    CREATE OR REPLACE FUNCTION public._test_021_fail_notif_trigger()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $fn$
    BEGIN
        IF NEW.message LIKE '%FORCE_RECONCILE_ERROR_021%' THEN
            RAISE EXCEPTION 'Simulated notification dispatch error' USING ERRCODE = 'P0001';
        END IF;
        RETURN NEW;
    END;
    $fn$;

    CREATE TRIGGER trg_test_021_fail_notif
    BEFORE INSERT ON public.notifications
    FOR EACH ROW
    EXECUTE FUNCTION public._test_021_fail_notif_trigger();

    -- ------------------------------------------------------------------------
    -- TEST 1: Recruiter CAN inspect applicant profile (no PII phone leak),
    --         while unrelated recruiter and other worker are blocked
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT public.get_application_applicant_profile(v_app_id) INTO v_applicant_json;
    IF v_applicant_json ->> 'full_name' <> 'Test Candidate 021'
       OR (v_applicant_json ? 'phone')
       OR jsonb_array_length(v_applicant_json -> 'skills') <> 1 THEN
        RAISE EXCEPTION 'FAIL: Owning recruiter applicant profile payload unexpected: %', v_applicant_json;
    END IF;

    -- Recruiter CANNOT access WITHDRAWN applicant profile or summary
    BEGIN
        PERFORM public.get_application_applicant_profile(v_withdrawn_app_id);
        RAISE EXCEPTION 'FAIL: Recruiter accessed WITHDRAWN applicant profile';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    SELECT COUNT(*) INTO v_cnt FROM public.get_recruiter_applicants_summary(ARRAY[v_withdrawn_job_id]);
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Recruiter summary included WITHDRAWN application';
    END IF;

    -- Recruiter CAN update and delete own job translation
    UPDATE public.job_translations SET translated_title = 'సోలార్ టెక్నీషియన్' WHERE id = v_tr_id;
    IF (SELECT translated_title FROM public.job_translations WHERE id = v_tr_id) <> 'సోలార్ టెక్నీషియన్' THEN
        RAISE EXCEPTION 'FAIL: Owning recruiter failed to update job translation';
    END IF;

    RESET ROLE;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_other_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.get_application_applicant_profile(v_app_id);
        RAISE EXCEPTION 'FAIL: Unrelated recruiter read applicant profile';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Unrelated recruiter CANNOT update/delete another job's translation
    UPDATE public.job_translations SET translated_title = 'Hijacked' WHERE id = v_tr_id;
    DELETE FROM public.job_translations WHERE id = v_tr_id;
    IF (SELECT translated_title FROM public.job_translations WHERE id = v_tr_id) <> 'సోలార్ టెక్నీషియన్' THEN
        RAISE EXCEPTION 'FAIL: Unrelated recruiter modified another job translation';
    END IF;

    -- Non-admin CANNOT invoke reconcile_failed_job_notifications
    BEGIN
        PERFORM public.reconcile_failed_job_notifications(10);
        RAISE EXCEPTION 'FAIL: Ordinary user ran reconcile_failed_job_notifications';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 2: Worker CAN read public recruiter summary + reviews without private notes/docs,
    --         and submit own support ticket cleanly
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_other_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT public.get_public_job_recruiter_summary(v_job_id) INTO v_recruiter_json;
    IF v_recruiter_json ->> 'business_name' <> 'SunGrid Pvt Ltd'
       OR (v_recruiter_json ->> 'average_rating')::numeric <> 5
       OR (v_recruiter_json::text LIKE '%INTERNAL ADMIN SECRET%')
       OR (v_recruiter_json::text LIKE '%secret/doc.pdf%') THEN
        RAISE EXCEPTION 'FAIL: Public recruiter summary invalid or leaked private info';
    END IF;

    INSERT INTO public.support_requests (id, user_id, contact_name, reply_email, topic, subject, message)
    VALUES (v_support_id, v_other_worker, 'Other Candidate', 'w2@example.invalid', 'jobs', 'Need help finding shifts', 'Please help clarify why city filter shows zero shifts in my area.');

    BEGIN
        INSERT INTO public.support_requests (user_id, contact_name, reply_email, topic, subject, message)
        VALUES (v_other_worker, 'Other Candidate', 'w2@example.invalid', ' ', 'Invalid topic check', 'Topic with blank whitespace must fail DB CHECK constraint.');
        RAISE EXCEPTION 'FAIL: support_requests accepted blank topic';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO public.support_requests (user_id, contact_name, reply_email, topic, subject, message, status)
        VALUES (v_other_worker, 'Other', 'w2@example.invalid', 'jobs', 'Spoofed closed', 'Forged closed status directly should fail RLS check.', 'RESOLVED');
        RAISE EXCEPTION 'FAIL: User inserted non-OPEN support ticket';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    -- Enable worker availability now so TEST 3 reconciliation delivers the
    -- previously-missed notification cleanly without prior trigger emission.
    UPDATE public.worker_profiles
    SET availability_status = 'AVAILABLE'
    WHERE user_id = v_worker;

    -- Verify duplicate dispatch prevention & zero notification leakage on re-dispatch
    IF (
        SELECT COUNT(*)
        FROM public.notifications
        WHERE user_id = v_worker AND related_job_id = v_job_id
    ) <> 0 THEN
        RAISE EXCEPTION 'FAIL: Pre-condition expected 0 notifications before reconciliation';
    END IF;

    -- ------------------------------------------------------------------------
    -- TEST 3: Admin reconciles failed job notifications without mutating JWT
    --         claims, prevents duplicate notifications, avoids starvation, and
    --         exhausts permanently failing jobs cleanly
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin::text)::text, true);
    v_claims_before := current_setting('request.jwt.claims', true);
    SET LOCAL ROLE authenticated;

    -- With limit = 1, priority ordering picks newer fresh v_job_id (attempt_count=0) ahead of stuck v_bad_job_id
    SELECT public.reconcile_failed_job_notifications(1) INTO v_reconcile_json;
    IF (v_reconcile_json ->> 'processed_jobs')::integer <> 1
       OR (v_reconcile_json ->> 'total_notified')::integer < 1
       OR (v_reconcile_json ->> 'failed_retries')::integer <> 0 THEN
        RAISE EXCEPTION 'FAIL: Fresh job reconciliation failed or starved (%).', v_reconcile_json;
    END IF;

    v_claims_after := current_setting('request.jwt.claims', true);
    IF v_claims_after IS DISTINCT FROM v_claims_before THEN
        RAISE EXCEPTION 'FAIL: reconcile_failed_job_notifications mutated caller request.jwt.claims';
    END IF;

    -- Verify no duplicate auto-match notifications for (v_worker, v_job_id) even if dispatched again
    SELECT COUNT(*) INTO v_notif_cnt
    FROM public.notifications
    WHERE user_id = v_worker AND related_job_id = v_job_id;
    IF v_notif_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Expected exactly 1 notification for eligible worker, got %', v_notif_cnt;
    END IF;

    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    IF public.notify_matching_workers_for_job(v_job_id) <> 0 THEN
        RAISE EXCEPTION 'FAIL: Duplicate job match dispatch emitted repeat notification after reconciliation';
    END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin::text)::text, true);
    SET LOCAL ROLE authenticated;

    -- Next reconciliation handles remaining failing v_bad_job_id (3rd attempt -> exhausted)
    SELECT public.reconcile_failed_job_notifications(10) INTO v_reconcile_json;
    IF (v_reconcile_json ->> 'processed_jobs')::integer <> 1
       OR (v_reconcile_json ->> 'failed_retries')::integer <> 1
       OR (v_reconcile_json ->> 'exhausted_jobs')::integer <> 1 THEN
        RAISE EXCEPTION 'FAIL: Failing job was not recorded and marked exhausted cleanly (%).', v_reconcile_json;
    END IF;

    -- Exhausted job leaves the queue permanently (no starvation loop)
    SELECT public.reconcile_failed_job_notifications(10) INTO v_reconcile_json;
    IF (v_reconcile_json ->> 'processed_jobs')::integer <> 0 THEN
        RAISE EXCEPTION 'FAIL: Exhausted job re-entered reconciliation queue (%).', v_reconcile_json;
    END IF;

    RESET ROLE;
END $$;

ROLLBACK;
