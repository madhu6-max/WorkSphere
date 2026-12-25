-- ============================================================================
-- WORKSPHERE: Runtime Verification & Negative Security Test Suite for 016 & 020
-- Run inside a staging Postgres / Supabase SQL session with postgres
-- privileges inside a transaction; ends with ROLLBACK leaving zero test rows.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- A. Bucket & Structural Prechecks
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'resumes' AND public = FALSE AND file_size_limit = 5242880) THEN
        RAISE EXCEPTION 'FAIL: Private resumes bucket missing or misconfigured';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'verification-documents' AND public = FALSE AND file_size_limit = 5242880) THEN
        RAISE EXCEPTION 'FAIL: Private verification-documents bucket missing or misconfigured';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'avatars' AND public = TRUE AND file_size_limit = 2097152) THEN
        RAISE EXCEPTION 'FAIL: avatars bucket missing or misconfigured';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'verification_records'
          AND column_name IN ('document_path', 'document_name', 'document_mime_type', 'document_size')
        GROUP BY table_name
        HAVING COUNT(*) = 4
    ) THEN
        RAISE EXCEPTION 'FAIL: verification_records document columns missing';
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- B. Storage RLS, Ownership & Privacy Tests (Rolled Back Automatically)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_worker UUID := '11111111-1111-4111-8111-000000000011';
    v_recruiter UUID := '22222222-2222-4222-8222-000000000011';
    v_outsider UUID := '44444444-4444-4444-8444-000000000011';
    v_admin UUID := '33333333-3333-4333-8333-000000000011';

    v_vr_pending UUID := gen_random_uuid();
    v_vr_rejected UUID := gen_random_uuid();
    v_job_id UUID := gen_random_uuid();
    v_resume_id UUID := gen_random_uuid();
    v_app_id UUID := gen_random_uuid();

    v_doc_pending_path TEXT;
    v_doc_rejected_path TEXT;
    v_resume_path TEXT;
    v_avatar_worker TEXT;
    v_cnt INTEGER;
BEGIN
    v_doc_pending_path := v_worker::text || '/' || v_vr_pending::text || '/id_doc.pdf';
    v_doc_rejected_path := v_worker::text || '/' || v_vr_rejected::text || '/old_id.pdf';
    v_resume_path := v_worker::text || '/cv_test_020.pdf';
    v_avatar_worker := v_worker::text || '/avatar.png';

    INSERT INTO auth.users (id, email)
    VALUES
        (v_worker, 'worker-020@example.invalid'),
        (v_recruiter, 'recruiter-020@example.invalid'),
        (v_outsider, 'outsider-020@example.invalid'),
        (v_admin, 'admin-020@example.invalid')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name)
    VALUES
        (v_worker, 'Worker 020'),
        (v_recruiter, 'Recruiter 020'),
        (v_outsider, 'Outsider 020'),
        (v_admin, 'Admin 020')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role)
    VALUES
        (v_worker, 'JOB_SEEKER'),
        (v_recruiter, 'RECRUITER'),
        (v_outsider, 'JOB_SEEKER'),
        (v_admin, 'ADMIN')
    ON CONFLICT (user_id, role) DO NOTHING;

    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

    INSERT INTO public.verification_records (id, user_id, verification_type, verification_status, document_path)
    VALUES
        (v_vr_pending, v_worker, 'IDENTITY_BASIC', 'PENDING', NULL),
        (v_vr_rejected, v_worker, 'WORKER_IDENTITY', 'REJECTED', v_doc_rejected_path);

    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('verification-documents', v_doc_rejected_path, v_worker);

    INSERT INTO public.jobs (id, recruiter_id, title, description, vacancies, status, expires_at)
    VALUES (v_job_id, v_recruiter, 'Role 020', 'Verify resume access', 2, 'PUBLISHED', NOW() + interval '10 days');

    INSERT INTO public.resumes (id, worker_id, file_name, storage_path, file_type, file_size)
    VALUES (v_resume_id, v_worker, 'cv_test_020.pdf', v_resume_path, 'application/pdf', 1024);

    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('resumes', v_resume_path, v_worker);

    INSERT INTO public.applications (id, job_id, worker_id, resume_id, status)
    VALUES (v_app_id, v_job_id, v_worker, v_resume_id, 'APPLIED');

    -- ------------------------------------------------------------------------
    -- TEST 1: Verification documents upload / read / replace / delete security
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    -- Worker CAN upload under {own_uid}/{own_pending_vr_id}/filename
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('verification-documents', v_doc_pending_path, v_worker);

    -- Worker CANNOT upload into another user's folder
    BEGIN
        INSERT INTO storage.objects (bucket_id, name, owner)
        VALUES ('verification-documents', v_outsider::text || '/' || v_vr_pending::text || '/spoof.pdf', v_worker);
        RAISE EXCEPTION 'FAIL: Worker uploaded into another user verification path';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Worker CANNOT upload onto a REJECTED verification record
    BEGIN
        INSERT INTO storage.objects (bucket_id, name, owner)
        VALUES ('verification-documents', v_worker::text || '/' || v_vr_rejected::text || '/retry.pdf', v_worker);
        RAISE EXCEPTION 'FAIL: Worker uploaded onto REJECTED verification record';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Worker CANNOT update or delete submitted verification evidence
    UPDATE storage.objects SET name = v_doc_pending_path || '_x' WHERE bucket_id = 'verification-documents' AND name = v_doc_pending_path;
    DELETE FROM storage.objects WHERE bucket_id = 'verification-documents' AND name = v_doc_pending_path;
    IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'verification-documents' AND name = v_doc_pending_path) THEN
        RAISE EXCEPTION 'FAIL: Worker deleted verification document';
    END IF;

    -- Attach document_path via service_role so active SELECT check succeeds
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    UPDATE public.verification_records
    SET document_path = v_doc_pending_path
    WHERE id = v_vr_pending;

    -- Worker CAN view own active PENDING doc, CANNOT view REJECTED doc
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT COUNT(*) INTO v_cnt FROM storage.objects WHERE bucket_id = 'verification-documents' AND name = v_doc_pending_path;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Worker could not view own PENDING verification doc';
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM storage.objects WHERE bucket_id = 'verification-documents' AND name = v_doc_rejected_path;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Worker accessed REJECTED verification doc via Storage RLS';
    END IF;

    RESET ROLE;

    -- Outsider CANNOT view worker's verification records, verification document, or resume
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_outsider::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT COUNT(*) INTO v_cnt FROM public.verification_records WHERE user_id = v_worker;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Unrelated user read verification_records metadata';
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM storage.objects WHERE bucket_id IN ('verification-documents', 'resumes') AND name IN (v_doc_pending_path, v_resume_path);
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Unrelated user read private verification document or resume';
    END IF;

    RESET ROLE;

    -- Admin CAN view verification_records metadata + both PENDING and REJECTED verification docs
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT COUNT(*) INTO v_cnt FROM public.verification_records WHERE user_id = v_worker;
    IF v_cnt <> 2 THEN
        RAISE EXCEPTION 'FAIL: Admin could not read verification_records metadata (got %)', v_cnt;
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM storage.objects WHERE bucket_id = 'verification-documents' AND name IN (v_doc_pending_path, v_doc_rejected_path);
    IF v_cnt <> 2 THEN
        RAISE EXCEPTION 'FAIL: Admin could not review verification documents (got %)', v_cnt;
    END IF;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 2: Recruiter resume access, mutual-block denial & withdrawal check
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT COUNT(*) INTO v_cnt FROM public.resumes WHERE id = v_resume_id;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Owning recruiter could not read public.resumes row';
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM storage.objects WHERE bucket_id = 'resumes' AND name = v_resume_path;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL: Owning recruiter could not view active applicant resume';
    END IF;

    -- Create mutual block: recruiter loses resume & storage object access even before withdrawal
    INSERT INTO public.user_blocks (blocker_id, blocked_user_id)
    VALUES (v_recruiter, v_worker);

    SELECT COUNT(*) INTO v_cnt FROM public.resumes WHERE id = v_resume_id;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Recruiter accessed public.resumes across user block';
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM storage.objects WHERE bucket_id = 'resumes' AND name = v_resume_path;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Recruiter accessed resume storage object across user block';
    END IF;

    DELETE FROM public.user_blocks WHERE blocker_id = v_recruiter AND blocked_user_id = v_worker;

    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    UPDATE public.applications SET status = 'WITHDRAWN' WHERE id = v_app_id;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_recruiter::text)::text, true);
    SET LOCAL ROLE authenticated;

    SELECT COUNT(*) INTO v_cnt FROM storage.objects WHERE bucket_id = 'resumes' AND name = v_resume_path;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL: Recruiter accessed resume after application was WITHDRAWN';
    END IF;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- TEST 3: Avatar ownership & profile avatar_url safety
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_worker::text)::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('avatars', v_avatar_worker, v_worker);

    BEGIN
        UPDATE public.profiles SET avatar_url = 'javascript:alert(1)' WHERE id = v_worker;
        RAISE EXCEPTION 'FAIL: profiles allowed unsafe avatar_url scheme';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;

    BEGIN
        UPDATE public.profiles SET avatar_url = 'https://example.com/storage/v1/object/public/resumes/1/a.pdf' WHERE id = v_worker;
        RAISE EXCEPTION 'FAIL: avatar_url accepted private resumes path';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;

    PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_outsider::text)::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        INSERT INTO storage.objects (bucket_id, name, owner)
        VALUES ('avatars', v_worker::text || '/overwrite.png', v_outsider);
        RAISE EXCEPTION 'FAIL: Outsider uploaded avatar into worker folder';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    UPDATE storage.objects SET name = v_worker::text || '/hijack.png' WHERE bucket_id = 'avatars' AND name = v_avatar_worker;
    DELETE FROM storage.objects WHERE bucket_id = 'avatars' AND name = v_avatar_worker;
    IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'avatars' AND name = v_avatar_worker) THEN
        RAISE EXCEPTION 'FAIL: Outsider deleted worker avatar';
    END IF;

    RESET ROLE;
END $$;

ROLLBACK;
