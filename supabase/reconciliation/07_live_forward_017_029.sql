-- One-time WorkSphere reconciled upgrade: baseline 001–016, forward 017–029.
-- 022 is a retired no-op.  Do not replay after success.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- Begin 01_reconcile_017_security_and_integrity.sql
-- ============================================================================
-- WORKSPHERE: STAGE 1 — RECONCILE MIGRATION 017 (SECURITY & INTEGRITY)
-- Depends on: Migrations 001–016 (all 38 baseline tables verified present)
-- Run AFTER 00_preflight_data_and_drift_check.sql review & manual approval.
--
-- Idempotent & non-destructive:
--   - Uses verified auth.role() / auth.uid() ONLY inside SECURITY DEFINER
--     (never current_user or user_metadata).
--   - Adds constraints as NOT VALID first and validates ONLY if zero rows violate.
--   - Preserves existing user data, audit logs, and read history.
-- ============================================================================



-- 1. Privileged / non-self admin helper + recruiter_profiles protection
CREATE OR REPLACE FUNCTION public.is_privileged_or_other_admin(p_target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT := auth.role();
    v_uid UUID := auth.uid();
BEGIN
    IF v_jwt_role = 'service_role' AND v_uid IS NULL THEN
        RETURN TRUE;
    END IF;

    IF v_jwt_role = 'authenticated'
       AND v_uid IS NOT NULL
       AND p_target_user_id IS NOT NULL
       AND v_uid <> p_target_user_id
       AND EXISTS (
           SELECT 1
           FROM public.user_roles ur
           WHERE ur.user_id = v_uid
             AND ur.role = 'ADMIN'
       ) THEN
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.is_privileged_or_other_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_privileged_or_other_admin(UUID) TO authenticated, service_role;
ALTER FUNCTION public.is_privileged_or_other_admin(UUID) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.protect_recruiter_verification_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.verification_status IS NULL THEN
            NEW.verification_status := 'UNVERIFIED';
        END IF;

        IF NEW.verification_status <> 'UNVERIFIED'
           AND NOT public.is_privileged_or_other_admin(NEW.user_id) THEN
            RAISE EXCEPTION
                'Only authorized administrators or server operations may set recruiter verification_status.'
                USING ERRCODE = '42501';
        END IF;

        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION
                'recruiter_profiles.user_id is immutable and cannot be changed.'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.verification_status IS NULL THEN
            RAISE EXCEPTION
                'recruiter_profiles.verification_status cannot be updated to NULL.'
                USING ERRCODE = '23502';
        END IF;

        IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
           AND NOT public.is_privileged_or_other_admin(OLD.user_id) THEN
            RAISE EXCEPTION
                'Recruiters cannot modify their own verification_status.'
                USING ERRCODE = '42501';
        END IF;

        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.protect_recruiter_verification_status() OWNER TO postgres;

DROP TRIGGER IF EXISTS protect_recruiter_verification_status ON public.recruiter_profiles;

CREATE TRIGGER protect_recruiter_verification_status
BEFORE INSERT OR UPDATE
ON public.recruiter_profiles
FOR EACH ROW
EXECUTE FUNCTION public.protect_recruiter_verification_status();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'recruiter_profiles_verification_status_check'
          AND conrelid = 'public.recruiter_profiles'::regclass
    ) THEN
        ALTER TABLE public.recruiter_profiles
        ADD CONSTRAINT recruiter_profiles_verification_status_check
        CHECK (
            verification_status IS NOT NULL
            AND verification_status IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED')
        )
        NOT VALID;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.recruiter_profiles
        WHERE verification_status IS NULL
           OR verification_status NOT IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED')
    ) THEN
        ALTER TABLE public.recruiter_profiles
        VALIDATE CONSTRAINT recruiter_profiles_verification_status_check;
    END IF;
END $$;

DROP POLICY IF EXISTS "Admins can view all recruiter profiles" ON public.recruiter_profiles;

CREATE POLICY "Admins can view all recruiter profiles"
ON public.recruiter_profiles FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
);

DROP POLICY IF EXISTS "Admins can moderate other recruiter profiles" ON public.recruiter_profiles;

CREATE POLICY "Admins can moderate other recruiter profiles"
ON public.recruiter_profiles FOR UPDATE
TO authenticated
USING (
    user_id <> (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
)
WITH CHECK (
    user_id <> (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
);

-- 2. Mutual blocking helper & enforcement
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked_user
ON public.user_blocks(blocked_user_id, blocker_id);

CREATE OR REPLACE FUNCTION public.is_users_blocked(p_user_a UUID, p_user_b UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT := auth.role();
    v_uid UUID := auth.uid();
BEGIN
    IF p_user_a IS NULL OR p_user_b IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_jwt_role = 'service_role' AND v_uid IS NULL THEN
        NULL;
    ELSIF v_jwt_role = 'authenticated'
          AND v_uid IS NOT NULL
          AND (v_uid = p_user_a OR v_uid = p_user_b) THEN
        NULL;
    ELSE
        RAISE EXCEPTION 'Unauthorized block relationship lookup.'
            USING ERRCODE = '42501';
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.user_blocks ub
        WHERE (ub.blocker_id = p_user_a AND ub.blocked_user_id = p_user_b)
           OR (ub.blocker_id = p_user_b AND ub.blocked_user_id = p_user_a)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.is_users_blocked(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_users_blocked(UUID, UUID) TO authenticated, service_role;
ALTER FUNCTION public.is_users_blocked(UUID, UUID) OWNER TO postgres;

DROP POLICY IF EXISTS "Eligible participants can start conversations" ON public.conversations;

CREATE POLICY "Eligible participants can start conversations"
ON public.conversations FOR INSERT
TO authenticated
WITH CHECK (
    (
        worker_id = (SELECT auth.uid())
        OR recruiter_id = (SELECT auth.uid())
    )
    AND NOT public.is_users_blocked(worker_id, recruiter_id)
    AND EXISTS (
        SELECT 1
        FROM public.jobs j
        WHERE j.id = conversations.job_id
          AND j.recruiter_id = conversations.recruiter_id
          AND (
              j.status = 'PUBLISHED'
              OR EXISTS (
                  SELECT 1
                  FROM public.applications a
                  WHERE a.job_id = j.id
                    AND a.worker_id = conversations.worker_id
              )
          )
    )
);

DROP POLICY IF EXISTS "Participants can send messages" ON public.messages;

CREATE POLICY "Participants can send messages"
ON public.messages FOR INSERT
TO authenticated
WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.conversations c
        WHERE c.id = messages.conversation_id
          AND (
              c.worker_id = (SELECT auth.uid())
              OR c.recruiter_id = (SELECT auth.uid())
          )
          AND NOT public.is_users_blocked(c.worker_id, c.recruiter_id)
    )
);

-- 3. Application insertion hardening
DROP POLICY IF EXISTS "Workers can apply to published jobs" ON public.applications;

CREATE POLICY "Workers can apply to published jobs"
ON public.applications FOR INSERT
TO authenticated
WITH CHECK (
    worker_id = (SELECT auth.uid())
    AND status = 'APPLIED'
    AND recruiter_notes IS NULL
    AND EXISTS (
        SELECT 1
        FROM public.jobs j
        WHERE j.id = applications.job_id
          AND j.status = 'PUBLISHED'
          AND j.filled_vacancies < j.vacancies
          AND j.recruiter_id <> (SELECT auth.uid())
          AND (j.expires_at IS NULL OR j.expires_at > NOW())
          AND NOT public.is_users_blocked((SELECT auth.uid()), j.recruiter_id)
          AND (
              j.resume_requirement <> 'MANDATORY'
              OR applications.resume_id IS NOT NULL
          )
    )
    AND (
        resume_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.resumes r
            WHERE r.id = applications.resume_id
              AND r.worker_id = (SELECT auth.uid())
        )
    )
);

-- 4. Interview permission hardening (removes overly permissive worker INSERT policy)
DROP POLICY IF EXISTS "Application participants can create interviews" ON public.interviews;
DROP POLICY IF EXISTS "Recruiters can create interviews for own jobs" ON public.interviews;

CREATE POLICY "Recruiters can create interviews for own jobs"
ON public.interviews FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.id = interviews.application_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND NOT public.is_users_blocked(a.worker_id, j.recruiter_id)
    )
);

DROP POLICY IF EXISTS "Recruiters can update interviews for own jobs" ON public.interviews;

CREATE POLICY "Recruiters can update interviews for own jobs"
ON public.interviews FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.id = interviews.application_id
          AND j.recruiter_id = (SELECT auth.uid())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.id = interviews.application_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND NOT public.is_users_blocked(a.worker_id, j.recruiter_id)
    )
);

-- 5. Job & user safety report integrity
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'job_reports_target_required'
          AND conrelid = 'public.job_reports'::regclass
    ) THEN
        ALTER TABLE public.job_reports
        ADD CONSTRAINT job_reports_target_required
        CHECK (job_id IS NOT NULL OR reported_user_id IS NOT NULL)
        NOT VALID;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.job_reports
        WHERE job_id IS NULL AND reported_user_id IS NULL
    ) THEN
        ALTER TABLE public.job_reports
        VALIDATE CONSTRAINT job_reports_target_required;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'job_reports_no_self_report'
          AND conrelid = 'public.job_reports'::regclass
    ) THEN
        ALTER TABLE public.job_reports
        ADD CONSTRAINT job_reports_no_self_report
        CHECK (reported_user_id IS NULL OR reporter_id <> reported_user_id)
        NOT VALID;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.job_reports
        WHERE reported_user_id IS NOT NULL AND reporter_id = reported_user_id
    ) THEN
        ALTER TABLE public.job_reports
        VALIDATE CONSTRAINT job_reports_no_self_report;
    END IF;
END $$;

DROP POLICY IF EXISTS "Users can submit reports" ON public.job_reports;

CREATE POLICY "Users can submit reports"
ON public.job_reports FOR INSERT
TO authenticated
WITH CHECK (
    reporter_id = (SELECT auth.uid())
    AND report_status = 'PENDING'
    AND (job_id IS NOT NULL OR reported_user_id IS NOT NULL)
    AND (reported_user_id IS NULL OR reported_user_id <> (SELECT auth.uid()))
    AND (
        job_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.jobs j
            WHERE j.id = job_reports.job_id
              AND j.recruiter_id <> (SELECT auth.uid())
              AND (
                  job_reports.reported_user_id IS NULL
                  OR job_reports.reported_user_id = j.recruiter_id
              )
        )
    )
);

DROP POLICY IF EXISTS "Admins can view all job reports" ON public.job_reports;

CREATE POLICY "Admins can view all job reports"
ON public.job_reports FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
);

-- 6. Audit logs append-only protection & admin read access
REVOKE ALL PRIVILEGES ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;
GRANT SELECT, INSERT ON TABLE public.audit_logs TO service_role;

DROP POLICY IF EXISTS "Admins can view audit logs" ON public.audit_logs;

CREATE POLICY "Admins can view audit logs"
ON public.audit_logs FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
);

CREATE OR REPLACE FUNCTION public.protect_audit_logs_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are append-only and cannot be modified or deleted.'
        USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.protect_audit_logs_immutability() OWNER TO postgres;

DROP TRIGGER IF EXISTS protect_audit_logs_immutability ON public.audit_logs;

CREATE TRIGGER protect_audit_logs_immutability
BEFORE UPDATE OR DELETE
ON public.audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.protect_audit_logs_immutability();



-- End 01_reconcile_017_security_and_integrity.sql

-- Begin 02_reconcile_018_workflows_and_realtime.sql
-- ============================================================================
-- WORKSPHERE: STAGE 2 — RECONCILE MIGRATION 018 (WORKFLOWS, MESSAGING & HIRING)
-- Depends on: Stage 1 (public.is_users_blocked(uuid, uuid)) & Migrations 001–016
--
-- Handles overlapping baseline objects explicitly:
--   - `create_hiring_offer(uuid, date)` & `confirm_hiring_offer(uuid)` from 006
--     and `resolve_employment_dispute(uuid, text, text, text)` from 009 are
--     replaced in-place to add mutual-block checks & admin self-dispute guards.
--   - Tightens `"Users can submit own appeals"` (004) cleanly.
-- ============================================================================



-- 1. Application lifecycle RPCs
CREATE OR REPLACE FUNCTION public.withdraw_application(
    p_application_id UUID
)
RETURNS public.applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_app public.applications%ROWTYPE;
    v_updated public.applications%ROWTYPE;
    v_job_recruiter_id UUID;
    v_job_title TEXT;
    v_emp_status TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to withdraw an application'
            USING ERRCODE = '42501';
    END IF;

    IF p_application_id IS NULL THEN
        RAISE EXCEPTION 'Application ID is required'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_app FROM public.applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_app.worker_id <> v_uid THEN
        RAISE EXCEPTION 'Only the applicant can withdraw this application' USING ERRCODE = '42501';
    END IF;

    IF v_app.status = 'WITHDRAWN' THEN
        RAISE EXCEPTION 'Application has already been withdrawn' USING ERRCODE = 'P0001';
    END IF;

    IF v_app.status = 'REJECTED' THEN
        RAISE EXCEPTION 'Rejected applications cannot be withdrawn' USING ERRCODE = 'P0001';
    END IF;

    IF v_app.status IN ('ACCEPTED', 'JOINED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Accepted, joined, or completed applications cannot be withdrawn directly; use cancel_unjoined_employment or the dispute workflow where applicable'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT e.employment_status
    INTO v_emp_status
    FROM public.employment_records e
    WHERE e.application_id = p_application_id
      AND e.employment_status IN ('OFFERED', 'CONFIRMED', 'JOINED', 'COMPLETED')
    LIMIT 1
    FOR UPDATE;

    IF v_emp_status IN ('CONFIRMED', 'JOINED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Confirmed or active employment offers must be cancelled via cancel_unjoined_employment to keep job vacancy counts accurate'
            USING ERRCODE = 'P0001';
    END IF;

    IF v_emp_status = 'OFFERED' THEN
        UPDATE public.employment_records
        SET employment_status = 'CANCELLED', updated_at = NOW()
        WHERE application_id = p_application_id AND employment_status = 'OFFERED';
    END IF;

    UPDATE public.interviews
    SET status = 'CANCELLED', updated_at = NOW()
    WHERE application_id = p_application_id AND status IN ('SCHEDULED', 'RESCHEDULED');

    UPDATE public.applications
    SET status = 'WITHDRAWN', updated_at = NOW()
    WHERE id = p_application_id
    RETURNING * INTO v_updated;

    SELECT j.recruiter_id, j.title INTO v_job_recruiter_id, v_job_title
    FROM public.jobs j WHERE j.id = v_app.job_id;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (
        v_uid,
        'APPLICATION_WITHDRAWN',
        'applications',
        p_application_id,
        jsonb_build_object('previous_status', v_app.status, 'job_id', v_app.job_id)
    );

    IF v_job_recruiter_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, notification_type, title, message, related_job_id)
        VALUES (
            v_job_recruiter_id,
            'APPLICATION_WITHDRAWN',
            'Application withdrawn',
            'An applicant withdrew their application for "' || COALESCE(v_job_title, 'your job posting') || '".',
            v_app.job_id
        );
    END IF;

    RETURN v_updated;
END;
$$;

ALTER FUNCTION public.withdraw_application(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.withdraw_application(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_application(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_application_status(
    p_application_id UUID,
    p_new_status TEXT,
    p_recruiter_notes TEXT DEFAULT NULL
)
RETURNS public.applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_target_status TEXT := UPPER(BTRIM(COALESCE(p_new_status, '')));
    v_clean_notes TEXT;
    v_app public.applications%ROWTYPE;
    v_updated public.applications%ROWTYPE;
    v_job_recruiter_id UUID;
    v_job_title TEXT;
    v_emp_status TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to update application status' USING ERRCODE = '42501';
    END IF;

    IF p_application_id IS NULL THEN
        RAISE EXCEPTION 'Application ID is required' USING ERRCODE = '22023';
    END IF;

    IF v_target_status IN ('ACCEPTED', 'JOINED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Hiring statuses (%) must be processed through the hiring offer and employment RPCs', v_target_status
            USING ERRCODE = 'P0001';
    END IF;

    IF v_target_status NOT IN ('SHORTLISTED', 'INTERVIEW', 'REJECTED') THEN
        RAISE EXCEPTION 'Unsupported recruiter application status transition target: %', v_target_status
            USING ERRCODE = '22023';
    END IF;

    IF p_recruiter_notes IS NOT NULL THEN
        v_clean_notes := NULLIF(BTRIM(p_recruiter_notes), '');
        IF v_clean_notes IS NOT NULL AND CHAR_LENGTH(v_clean_notes) > 2000 THEN
            RAISE EXCEPTION 'Recruiter notes cannot exceed 2000 characters' USING ERRCODE = '22023';
        END IF;
    END IF;

    SELECT * INTO v_app FROM public.applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT j.recruiter_id, j.title INTO v_job_recruiter_id, v_job_title
    FROM public.jobs j WHERE j.id = v_app.job_id;

    IF v_job_recruiter_id IS NULL OR v_job_recruiter_id <> v_uid THEN
        RAISE EXCEPTION 'Only the owning recruiter can update application status' USING ERRCODE = '42501';
    END IF;

    IF public.is_users_blocked(v_uid, v_app.worker_id) THEN
        RAISE EXCEPTION 'Cannot modify application status while a user block exists between participants'
            USING ERRCODE = '42501';
    END IF;

    IF v_app.status IN ('WITHDRAWN', 'REJECTED', 'ACCEPTED', 'JOINED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Cannot update application from status %', v_app.status USING ERRCODE = 'P0001';
    END IF;

    IF v_app.status = 'INTERVIEW' AND v_target_status = 'SHORTLISTED' THEN
        RAISE EXCEPTION 'Applications in INTERVIEW stage cannot move backward to SHORTLISTED'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT e.employment_status
    INTO v_emp_status
    FROM public.employment_records e
    WHERE e.application_id = p_application_id
      AND e.employment_status IN ('OFFERED', 'CONFIRMED', 'JOINED', 'COMPLETED')
    LIMIT 1
    FOR UPDATE;

    IF v_emp_status IN ('CONFIRMED', 'JOINED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Cannot alter application status once employment offer is confirmed or active'
            USING ERRCODE = 'P0001';
    END IF;

    IF v_target_status = 'REJECTED' THEN
        IF v_emp_status = 'OFFERED' THEN
            UPDATE public.employment_records
            SET employment_status = 'CANCELLED', updated_at = NOW()
            WHERE application_id = p_application_id AND employment_status = 'OFFERED';
        END IF;

        UPDATE public.interviews
        SET status = 'CANCELLED', updated_at = NOW()
        WHERE application_id = p_application_id AND status IN ('SCHEDULED', 'RESCHEDULED');
    END IF;

    UPDATE public.applications
    SET status = v_target_status,
        recruiter_notes = CASE WHEN p_recruiter_notes IS NULL THEN recruiter_notes ELSE v_clean_notes END,
        updated_at = NOW()
    WHERE id = p_application_id
    RETURNING * INTO v_updated;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (
        v_uid,
        'APPLICATION_STATUS_UPDATED',
        'applications',
        p_application_id,
        jsonb_build_object('previous_status', v_app.status, 'new_status', v_target_status, 'job_id', v_app.job_id)
    );

    IF v_target_status IS DISTINCT FROM v_app.status THEN
        INSERT INTO public.notifications (user_id, notification_type, title, message, related_job_id)
        VALUES (
            v_app.worker_id,
            'APPLICATION_STATUS_UPDATED',
            'Application status updated',
            'Your application for "' || COALESCE(v_job_title, 'a job') || '" moved to ' || v_target_status || '.',
            v_app.job_id
        );
    END IF;

    RETURN v_updated;
END;
$$;

ALTER FUNCTION public.update_application_status(UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_application_status(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_application_status(UUID, TEXT, TEXT) TO authenticated;

-- 2. Interviews updated_at & integrity trigger
ALTER TABLE public.interviews
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.enforce_interview_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_app_status TEXT;
BEGIN
    SELECT a.status INTO v_app_status FROM public.applications a WHERE a.id = NEW.application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Referenced application does not exist' USING ERRCODE = '23503';
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.status := UPPER(BTRIM(COALESCE(NEW.status, 'SCHEDULED')));
        IF NEW.status NOT IN ('SCHEDULED', 'RESCHEDULED') THEN
            RAISE EXCEPTION 'New interviews must start in SCHEDULED or RESCHEDULED status' USING ERRCODE = 'P0001';
        END IF;
        IF v_app_status IN ('WITHDRAWN', 'REJECTED', 'COMPLETED') THEN
            RAISE EXCEPTION 'Cannot schedule an interview for a withdrawn, rejected, or completed application' USING ERRCODE = 'P0001';
        END IF;
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    IF NEW.application_id IS DISTINCT FROM OLD.application_id THEN
        RAISE EXCEPTION 'Interview application_id cannot be reassigned' USING ERRCODE = '42501';
    END IF;

    NEW.created_at := OLD.created_at;
    NEW.status := UPPER(BTRIM(COALESCE(NEW.status, OLD.status)));

    IF OLD.status IN ('COMPLETED', 'CANCELLED') THEN
        IF NEW.status IS DISTINCT FROM OLD.status THEN
            RAISE EXCEPTION 'Completed or cancelled interviews cannot transition to another status' USING ERRCODE = 'P0001';
        END IF;
        IF NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at
           OR NEW.interview_mode IS DISTINCT FROM OLD.interview_mode
           OR NEW.meeting_link IS DISTINCT FROM OLD.meeting_link
           OR NEW.location IS DISTINCT FROM OLD.location
           OR NEW.time_zone IS DISTINCT FROM OLD.time_zone THEN
            RAISE EXCEPTION 'Schedule details cannot be modified after an interview is %', OLD.status USING ERRCODE = 'P0001';
        END IF;
    END IF;

    IF OLD.status = 'RESCHEDULED' AND NEW.status = 'SCHEDULED' THEN
        NEW.status := 'RESCHEDULED';
    END IF;

    IF NEW.status = 'SCHEDULED' AND (
        NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at
        OR NEW.time_zone IS DISTINCT FROM OLD.time_zone
        OR NEW.interview_mode IS DISTINCT FROM OLD.interview_mode
        OR NEW.meeting_link IS DISTINCT FROM OLD.meeting_link
        OR NEW.location IS DISTINCT FROM OLD.location
    ) THEN
        NEW.status := 'RESCHEDULED';
    END IF;

    IF NEW.status IN ('SCHEDULED', 'RESCHEDULED')
       AND v_app_status IN ('WITHDRAWN', 'REJECTED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Cannot reschedule or activate an interview for a withdrawn, rejected, or completed application'
            USING ERRCODE = 'P0001';
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_interview_integrity() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_enforce_interview_integrity ON public.interviews;

CREATE TRIGGER trg_enforce_interview_integrity
BEFORE INSERT OR UPDATE ON public.interviews
FOR EACH ROW
EXECUTE FUNCTION public.enforce_interview_integrity();

-- 3. Recipient-only message read receipts & Realtime for public.messages
CREATE OR REPLACE FUNCTION public.mark_conversation_messages_read(
    p_conversation_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_worker_id UUID;
    v_recruiter_id UUID;
    v_updated_count INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to mark messages read' USING ERRCODE = '42501';
    END IF;

    IF p_conversation_id IS NULL THEN
        RAISE EXCEPTION 'Conversation ID is required' USING ERRCODE = '22023';
    END IF;

    SELECT c.worker_id, c.recruiter_id INTO v_worker_id, v_recruiter_id
    FROM public.conversations c WHERE c.id = p_conversation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_uid <> v_worker_id AND v_uid <> v_recruiter_id THEN
        RAISE EXCEPTION 'Only conversation participants can mark messages as read' USING ERRCODE = '42501';
    END IF;

    UPDATE public.messages
    SET read_at = NOW()
    WHERE conversation_id = p_conversation_id
      AND sender_id <> v_uid
      AND read_at IS NULL;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
    RETURN v_updated_count;
END;
$$;

ALTER FUNCTION public.mark_conversation_messages_read(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.mark_conversation_messages_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_conversation_messages_read(UUID) TO authenticated;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'messages'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
        END IF;
    END IF;
END;
$$;

-- 4. Dispute withdrawal & tightened appeals policy
CREATE OR REPLACE FUNCTION public.withdraw_employment_dispute(
    p_dispute_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS public.employment_disputes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_clean_reason TEXT := NULLIF(BTRIM(COALESCE(p_reason, '')), '');
    v_dispute public.employment_disputes%ROWTYPE;
    v_updated public.employment_disputes%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to withdraw a dispute' USING ERRCODE = '42501';
    END IF;
    IF p_dispute_id IS NULL THEN
        RAISE EXCEPTION 'Dispute ID is required' USING ERRCODE = '22023';
    END IF;
    IF v_clean_reason IS NOT NULL AND CHAR_LENGTH(v_clean_reason) > 500 THEN
        RAISE EXCEPTION 'Withdrawal reason cannot exceed 500 characters' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_dispute FROM public.employment_disputes WHERE id = p_dispute_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employment dispute not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_dispute.reporter_id <> v_uid THEN
        RAISE EXCEPTION 'Only the dispute reporter can withdraw this dispute' USING ERRCODE = '42501';
    END IF;
    IF v_dispute.status NOT IN ('OPEN', 'UNDER_REVIEW', 'WAITING_FOR_RESPONSE', 'ESCALATED') THEN
        RAISE EXCEPTION 'Resolved, rejected, or already withdrawn disputes cannot be withdrawn' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.employment_disputes
    SET status = 'WITHDRAWN', updated_at = NOW()
    WHERE id = p_dispute_id
    RETURNING * INTO v_updated;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (
        v_uid,
        'EMPLOYMENT_DISPUTE_WITHDRAWN',
        'employment_disputes',
        p_dispute_id,
        jsonb_build_object(
            'previous_status', v_dispute.status,
            'employment_record_id', v_dispute.employment_record_id,
            'reason', v_clean_reason
        )
    );

    RETURN v_updated;
END;
$$;

ALTER FUNCTION public.withdraw_employment_dispute(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.withdraw_employment_dispute(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_employment_dispute(UUID, TEXT) TO authenticated;

DROP POLICY IF EXISTS "Users can submit own appeals" ON public.moderation_appeals;

CREATE POLICY "Users can submit own appeals"
ON public.moderation_appeals
FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = user_id
    AND status = 'PENDING'
    AND admin_notes IS NULL
    AND (
        job_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.jobs j
            WHERE j.id = moderation_appeals.job_id
              AND j.recruiter_id = auth.uid()
        )
    )
);

-- 5. Upgrade overlapping 006 & 009 RPCs in-place (mutual block + self-dispute guards)
CREATE OR REPLACE FUNCTION public.create_hiring_offer(
    p_application_id UUID,
    p_expected_start_date DATE DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_job_id UUID;
    v_worker_id UUID;
    v_recruiter_id UUID;
    v_job_status TEXT;
    v_vacancies INTEGER;
    v_filled INTEGER;
    v_application_status TEXT;
    v_employment_id UUID;
    v_currency CHARACTER;
    v_frequency TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT a.job_id, a.worker_id, a.status
    INTO v_job_id, v_worker_id, v_application_status
    FROM public.applications a
    WHERE a.id = p_application_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application not found.';
    END IF;

    SELECT j.recruiter_id, j.status, j.vacancies, j.filled_vacancies, j.currency_code, j.payment_frequency
    INTO v_recruiter_id, v_job_status, v_vacancies, v_filled, v_currency, v_frequency
    FROM public.jobs j
    WHERE j.id = v_job_id
    FOR UPDATE;

    IF NOT FOUND OR v_recruiter_id <> v_uid THEN
        RAISE EXCEPTION 'You are not authorized to hire for this job.';
    END IF;

    IF public.is_users_blocked(v_recruiter_id, v_worker_id) THEN
        RAISE EXCEPTION 'Hiring offers are restricted due to a mutual user block.' USING ERRCODE = '42501';
    END IF;

    IF v_job_status <> 'PUBLISHED' OR v_filled >= v_vacancies THEN
        RAISE EXCEPTION 'No active vacancy is available.';
    END IF;

    IF v_application_status NOT IN ('SHORTLISTED', 'INTERVIEW') THEN
        RAISE EXCEPTION 'Application is not ready for a hiring offer.';
    END IF;

    INSERT INTO public.employment_records (
        application_id, job_id, worker_id, recruiter_id, employment_status,
        currency_code, payment_frequency, expected_start_date, worker_confirmed, recruiter_confirmed
    )
    VALUES (
        p_application_id, v_job_id, v_worker_id, v_recruiter_id, 'OFFERED',
        v_currency, v_frequency, p_expected_start_date, FALSE, TRUE
    )
    RETURNING id INTO v_employment_id;

    RETURN v_employment_id;
END;
$$;

ALTER FUNCTION public.create_hiring_offer(UUID, DATE) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_hiring_offer(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_hiring_offer(UUID, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_hiring_offer(
    p_employment_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_record public.employment_records%ROWTYPE;
    v_job public.jobs%ROWTYPE;
    v_new_filled INTEGER;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO v_record FROM public.employment_records WHERE id = p_employment_id FOR UPDATE;
    IF NOT FOUND OR v_record.worker_id <> v_uid THEN
        RAISE EXCEPTION 'Hiring offer not found or access denied.';
    END IF;

    IF public.is_users_blocked(v_record.worker_id, v_record.recruiter_id) THEN
        RAISE EXCEPTION 'Hiring offer confirmation is restricted due to a mutual user block.' USING ERRCODE = '42501';
    END IF;

    IF v_record.employment_status <> 'OFFERED' OR v_record.recruiter_confirmed IS NOT TRUE THEN
        RAISE EXCEPTION 'This offer cannot be confirmed.';
    END IF;

    SELECT * INTO v_job FROM public.jobs WHERE id = v_record.job_id FOR UPDATE;
    IF NOT FOUND OR v_job.status <> 'PUBLISHED' OR v_job.filled_vacancies >= v_job.vacancies THEN
        RAISE EXCEPTION 'No vacancy is available for confirmation.';
    END IF;

    v_new_filled := v_job.filled_vacancies + 1;

    UPDATE public.jobs
    SET filled_vacancies = v_new_filled,
        status = CASE WHEN v_new_filled >= v_job.vacancies THEN 'FILLED' ELSE status END,
        updated_at = NOW()
    WHERE id = v_job.id;

    UPDATE public.employment_records
    SET worker_confirmed = TRUE, employment_status = 'CONFIRMED', updated_at = NOW()
    WHERE id = p_employment_id;

    UPDATE public.applications
    SET status = 'ACCEPTED', updated_at = NOW()
    WHERE id = v_record.application_id;
END;
$$;

ALTER FUNCTION public.confirm_hiring_offer(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.confirm_hiring_offer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_hiring_offer(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_employment_dispute(
    p_dispute_id UUID,
    p_new_status TEXT,
    p_admin_notes TEXT DEFAULT NULL,
    p_resolution TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_admin_id UUID := auth.uid();
    v_dispute public.employment_disputes%ROWTYPE;
    v_result UUID;
BEGIN
    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_admin_id AND ur.role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
    END IF;

    IF p_new_status NOT IN ('UNDER_REVIEW', 'WAITING_FOR_RESPONSE', 'RESOLVED', 'REJECTED', 'ESCALATED') THEN
        RAISE EXCEPTION 'Invalid dispute status';
    END IF;

    IF p_new_status IN ('RESOLVED', 'REJECTED') AND NULLIF(TRIM(p_resolution), '') IS NULL THEN
        RAISE EXCEPTION 'A resolution explanation is required';
    END IF;

    SELECT * INTO v_dispute FROM public.employment_disputes WHERE id = p_dispute_id FOR UPDATE;
    IF NOT FOUND OR v_dispute.status IN ('RESOLVED', 'REJECTED', 'WITHDRAWN') THEN
        RAISE EXCEPTION 'Dispute not found or already closed';
    END IF;

    IF v_admin_id IN (v_dispute.reporter_id, v_dispute.reported_user_id) THEN
        RAISE EXCEPTION 'Administrators cannot resolve disputes they are personally involved in.'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.employment_disputes
    SET status = p_new_status,
        admin_notes = p_admin_notes,
        resolution = p_resolution,
        resolved_by = CASE WHEN p_new_status IN ('RESOLVED', 'REJECTED') THEN v_admin_id ELSE NULL END,
        resolved_at = CASE WHEN p_new_status IN ('RESOLVED', 'REJECTED') THEN NOW() ELSE NULL END,
        updated_at = NOW()
    WHERE id = p_dispute_id
    RETURNING id INTO v_result;

    RETURN v_result;
END;
$$;

ALTER FUNCTION public.resolve_employment_dispute(UUID, TEXT, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_employment_dispute(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_employment_dispute(UUID, TEXT, TEXT, TEXT) TO authenticated;



-- End 02_reconcile_018_workflows_and_realtime.sql

-- Begin 03_reconcile_019_notifications_realtime.sql
-- ============================================================================
-- WORKSPHERE: STAGE 3 — RECONCILE MIGRATION 019 (NOTIFICATIONS & REALTIME)
-- Depends on: Stage 1 (017) & Stage 2 (018)
--
-- Data-safety improvement over raw 019:
--   - Does NOT silently DELETE existing rows from public.notifications.
--   - Checks for pre-existing duplicate (user_id, related_job_id) auto-match rows;
--     if duplicates exist, aborts safely requesting manual approval before index creation.
-- ============================================================================



-- 1. Extend public.notification_preferences cleanly
ALTER TABLE public.notification_preferences
ADD COLUMN IF NOT EXISTS interview_updates_enabled BOOLEAN NOT NULL DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS hiring_updates_enabled BOOLEAN NOT NULL DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS trust_safety_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Verify zero pre-existing duplicate auto-match notifications before creating unique index
DO $$
DECLARE
    v_dup_count BIGINT := 0;
BEGIN
    SELECT COALESCE(SUM(cnt - 1), 0)
    INTO v_dup_count
    FROM (
        SELECT COUNT(*) AS cnt
        FROM public.notifications
        WHERE related_job_id IS NOT NULL
          AND notification_type IN ('NEW_MATCHING_JOB', 'URGENT_JOB_MATCH')
        GROUP BY user_id, related_job_id
        HAVING COUNT(*) > 1
    ) dup;

    IF v_dup_count > 0 THEN
        RAISE EXCEPTION
            'Manual approval required: % duplicate auto-match row(s) exist in public.notifications and would block uq_notifications_job_match_once. Review and run approved deduplication before retrying Stage 3.',
            v_dup_count;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_job_match_once
ON public.notifications (user_id, related_job_id)
WHERE related_job_id IS NOT NULL
  AND notification_type IN ('NEW_MATCHING_JOB', 'URGENT_JOB_MATCH');

-- 3. Harden table privileges & immutability
REVOKE INSERT, DELETE, TRUNCATE ON TABLE public.notifications FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.protect_notifications_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.user_id IS DISTINCT FROM OLD.user_id
           OR NEW.notification_type IS DISTINCT FROM OLD.notification_type
           OR NEW.title IS DISTINCT FROM OLD.title
           OR NEW.message IS DISTINCT FROM OLD.message
           OR NEW.related_job_id IS DISTINCT FROM OLD.related_job_id
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Only notification read state (is_read) may be modified by users'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.protect_notifications_immutability() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_protect_notifications_immutability ON public.notifications;

CREATE TRIGGER trg_protect_notifications_immutability
BEFORE UPDATE ON public.notifications
FOR EACH ROW
EXECUTE FUNCTION public.protect_notifications_immutability();

-- 4. Central preference & account status checker
CREATE OR REPLACE FUNCTION public.is_notification_enabled_for_user(
    p_user_id UUID,
    p_notification_type TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT := auth.role();
    v_uid UUID := auth.uid();
    v_pref public.notification_preferences%ROWTYPE;
    v_type TEXT := UPPER(BTRIM(COALESCE(p_notification_type, '')));
    v_is_active_user BOOLEAN := FALSE;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN FALSE;
    END IF;

    IF pg_trigger_depth() = 0
       AND v_jwt_role IS DISTINCT FROM 'service_role'
       AND v_uid IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized notification preference lookup' USING ERRCODE = '42501';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = p_user_id
          AND u.deleted_at IS NULL
          AND (u.banned_until IS NULL OR u.banned_until <= NOW())
    )
    INTO v_is_active_user;

    IF NOT v_is_active_user THEN
        RETURN FALSE;
    END IF;

    SELECT * INTO v_pref FROM public.notification_preferences np WHERE np.user_id = p_user_id;
    IF NOT FOUND THEN
        RETURN TRUE;
    END IF;

    IF COALESCE(v_pref.frequency, 'INSTANT') = 'OFF' THEN
        RETURN FALSE;
    END IF;

    IF v_type = 'NEW_MATCHING_JOB' THEN
        RETURN COALESCE(v_pref.matching_jobs_enabled, TRUE);
    ELSIF v_type = 'URGENT_JOB_MATCH' THEN
        RETURN COALESCE(v_pref.urgent_jobs_enabled, TRUE);
    ELSIF v_type IN ('APPLICATION_SUBMITTED', 'APPLICATION_STATUS_UPDATED', 'APPLICATION_WITHDRAWN') THEN
        RETURN COALESCE(v_pref.application_updates_enabled, TRUE);
    ELSIF v_type IN ('INTERVIEW_SCHEDULED', 'INTERVIEW_RESCHEDULED', 'INTERVIEW_COMPLETED', 'INTERVIEW_CANCELLED') THEN
        RETURN COALESCE(v_pref.interview_updates_enabled, TRUE);
    ELSIF v_type = 'NEW_MESSAGE' THEN
        RETURN COALESCE(v_pref.message_alerts_enabled, TRUE);
    ELSIF v_type IN (
        'HIRING_OFFER_RECEIVED', 'HIRING_OFFER_CONFIRMED',
        'EMPLOYMENT_JOINED', 'EMPLOYMENT_COMPLETED', 'EMPLOYMENT_CANCELLED'
    ) THEN
        RETURN COALESCE(v_pref.hiring_updates_enabled, TRUE);
    ELSIF v_type IN (
        'VERIFICATION_UPDATE', 'VERIFICATION_APPROVED', 'VERIFICATION_REJECTED',
        'DISPUTE_SUBMITTED', 'DISPUTE_RESOLVED', 'DISPUTE_UPDATE',
        'APPEAL_UPDATE', 'REPORT_UPDATE', 'MODERATION_UPDATE', 'ACCOUNT_ALERT'
    ) THEN
        RETURN COALESCE(v_pref.trust_safety_enabled, TRUE);
    END IF;

    RETURN TRUE;
END;
$$;

ALTER FUNCTION public.is_notification_enabled_for_user(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_notification_enabled_for_user(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_notification_enabled_for_user(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.filter_notifications_by_preferences()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    NEW.is_read := COALESCE(NEW.is_read, FALSE);
    NEW.notification_type := UPPER(BTRIM(COALESCE(NEW.notification_type, '')));

    IF NEW.notification_type = '' THEN
        RETURN NULL;
    END IF;

    IF NOT public.is_notification_enabled_for_user(NEW.user_id, NEW.notification_type) THEN
        RETURN NULL;
    END IF;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.filter_notifications_by_preferences() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_filter_notifications_by_preferences ON public.notifications;

CREATE TRIGGER trg_filter_notifications_by_preferences
BEFORE INSERT ON public.notifications
FOR EACH ROW
EXECUTE FUNCTION public.filter_notifications_by_preferences();

-- 5. Job matching dispatcher & triggers
CREATE OR REPLACE FUNCTION public._dispatch_matching_job_notifications_internal(
    p_job_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_job public.jobs%ROWTYPE;
    v_cat_name TEXT;
    v_job_skill_count INTEGER := 0;
    v_has_schedules BOOLEAN := FALSE;
    v_has_weekend_schedule BOOLEAN := FALSE;
    v_notif_type TEXT;
    v_location_label TEXT;
    v_inserted_count INTEGER := 0;
BEGIN
    IF p_job_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT * INTO v_job FROM public.jobs j WHERE j.id = p_job_id;
    IF NOT FOUND OR v_job.status <> 'PUBLISHED' OR v_job.filled_vacancies >= v_job.vacancies THEN
        RETURN 0;
    END IF;

    IF v_job.expires_at IS NOT NULL AND v_job.expires_at <= NOW() THEN
        RETURN 0;
    END IF;

    SELECT jc.name INTO v_cat_name FROM public.job_categories jc WHERE jc.id = v_job.category_id;
    SELECT COUNT(*) INTO v_job_skill_count FROM public.job_skills js WHERE js.job_id = v_job.id;

    SELECT
        COUNT(*) > 0,
        BOOL_OR(jsch.day_of_week IN (0, 6) AND COALESCE(jsch.is_holiday, FALSE) = FALSE)
    INTO v_has_schedules, v_has_weekend_schedule
    FROM public.job_schedules jsch
    WHERE jsch.job_id = v_job.id;

    v_notif_type := CASE WHEN COALESCE(v_job.urgent, FALSE) THEN 'URGENT_JOB_MATCH' ELSE 'NEW_MATCHING_JOB' END;
    v_location_label := NULLIF(CONCAT_WS(', ', NULLIF(BTRIM(v_job.city), ''), NULLIF(BTRIM(v_job.country_code), '')), '');

    WITH candidate_workers AS (
        SELECT
            wp.user_id,
            (
                SELECT COUNT(*)
                FROM public.user_skills us
                JOIN public.job_skills js ON js.skill_id = us.skill_id
                WHERE us.user_id = wp.user_id AND js.job_id = v_job.id
            ) AS skill_overlap,
            EXISTS (
                SELECT 1
                FROM public.user_interests ui
                JOIN public.interests i ON i.id = ui.interest_id
                WHERE ui.user_id = wp.user_id
                  AND (
                      (
                          v_cat_name IS NOT NULL
                          AND (
                              LOWER(COALESCE(i.category, '')) = LOWER(v_cat_name)
                              OR LOWER(v_cat_name) LIKE '%' || LOWER(i.name) || '%'
                              OR LOWER(i.name) LIKE '%' || LOWER(SPLIT_PART(v_cat_name, ' ', 1)) || '%'
                          )
                      )
                      OR (
                          v_job.custom_category IS NOT NULL
                          AND BTRIM(v_job.custom_category) <> ''
                          AND (
                              LOWER(v_job.custom_category) LIKE '%' || LOWER(i.name) || '%'
                              OR LOWER(i.name) LIKE '%' || LOWER(BTRIM(v_job.custom_category)) || '%'
                          )
                      )
                  )
            ) AS interest_match,
            (v_job.city IS NOT NULL AND wp.preferred_city IS NOT NULL AND LOWER(BTRIM(wp.preferred_city)) = LOWER(BTRIM(v_job.city))) AS city_match,
            (v_job.country_code IS NOT NULL AND UPPER(COALESCE(NULLIF(BTRIM(wp.preferred_country), ''), NULLIF(BTRIM(p.country_code), ''), '')) = UPPER(BTRIM(v_job.country_code))) AS country_match,
            (v_job.employment_type IS NOT NULL AND wp.preferred_job_types IS NOT NULL AND v_job.employment_type = ANY(wp.preferred_job_types)) AS type_match
        FROM public.worker_profiles wp
        JOIN public.profiles p ON p.id = wp.user_id
        JOIN auth.users au ON au.id = wp.user_id
        LEFT JOIN LATERAL (
            SELECT wa_inner.availability_status
            FROM public.worker_availability wa_inner
            WHERE wa_inner.worker_id = wp.user_id
            ORDER BY wa_inner.updated_at DESC NULLS LAST
            LIMIT 1
        ) wa ON TRUE
        LEFT JOIN public.notification_preferences np ON np.user_id = wp.user_id
        WHERE wp.user_id <> v_job.recruiter_id
          AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = wp.user_id AND ur.role = 'JOB_SEEKER')
          AND au.deleted_at IS NULL
          AND (au.banned_until IS NULL OR au.banned_until <= NOW())
          AND COALESCE(UPPER(wp.availability_status), 'AVAILABLE') NOT IN ('UNAVAILABLE', 'TEMPORARILY_UNAVAILABLE', 'EMPLOYED', 'INACTIVE', 'SUSPENDED')
          AND COALESCE(wa.availability_status, 'AVAILABLE') NOT IN ('TEMPORARILY_UNAVAILABLE', 'EMPLOYED')
          AND NOT (COALESCE(wa.availability_status, '') = 'PART_TIME_ONLY' AND v_job.employment_type = 'FULL_TIME')
          AND NOT (COALESCE(wa.availability_status, '') = 'WEEKENDS_ONLY' AND v_has_schedules AND NOT COALESCE(v_has_weekend_schedule, FALSE))
          AND (v_job.employment_type IS NULL OR wp.preferred_job_types IS NULL OR COALESCE(cardinality(wp.preferred_job_types), 0) = 0 OR v_job.employment_type = ANY(wp.preferred_job_types))
          AND (v_job.work_mode = 'REMOTE' OR v_job.country_code IS NULL OR wp.preferred_country IS NULL OR UPPER(BTRIM(wp.preferred_country)) = UPPER(BTRIM(v_job.country_code)) OR COALESCE(wp.willing_to_relocate, FALSE) = TRUE)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = wp.user_id AND ub.blocked_user_id = v_job.recruiter_id)
                 OR (ub.blocker_id = v_job.recruiter_id AND ub.blocked_user_id = wp.user_id)
          )
          AND COALESCE(np.frequency, 'INSTANT') <> 'OFF'
          AND ((v_notif_type = 'URGENT_JOB_MATCH' AND COALESCE(np.urgent_jobs_enabled, TRUE) = TRUE) OR (v_notif_type = 'NEW_MATCHING_JOB' AND COALESCE(np.matching_jobs_enabled, TRUE) = TRUE))
          AND NOT EXISTS (
              SELECT 1 FROM public.notifications n
              WHERE n.user_id = wp.user_id AND n.related_job_id = v_job.id
                AND n.notification_type IN ('NEW_MATCHING_JOB', 'URGENT_JOB_MATCH')
          )
    ),
    scored_matches AS (
        SELECT
            cw.user_id,
            (LEAST(40, cw.skill_overlap * 20) + CASE WHEN cw.interest_match THEN 20 ELSE 0 END + CASE WHEN cw.city_match THEN 25 WHEN cw.country_match OR v_job.work_mode = 'REMOTE' THEN 15 ELSE 0 END + CASE WHEN cw.type_match THEN 15 ELSE 0 END + 10) AS match_score,
            cw.skill_overlap
        FROM candidate_workers cw
        WHERE (
            (v_job_skill_count > 0 AND (cw.skill_overlap > 0 OR cw.interest_match))
            OR (v_job_skill_count = 0 AND (cw.interest_match OR cw.city_match OR (cw.country_match AND cw.type_match) OR (v_job.work_mode = 'REMOTE' AND cw.type_match)))
        )
    )
    INSERT INTO public.notifications (user_id, notification_type, title, message, related_job_id, is_read)
    SELECT
        sm.user_id,
        v_notif_type,
        CASE WHEN v_notif_type = 'URGENT_JOB_MATCH' THEN 'Urgent job matching your profile' ELSE 'New job matching your profile' END,
        '"' || LEFT(COALESCE(v_job.title, 'Job Opportunity'), 120) || '"' || CASE WHEN v_location_label IS NOT NULL THEN ' in ' || v_location_label ELSE '' END || ' matches your skills, interests, or work preferences.',
        v_job.id,
        FALSE
    FROM scored_matches sm
    WHERE sm.match_score >= 30
    ORDER BY sm.match_score DESC, sm.skill_overlap DESC, sm.user_id
    LIMIT 200
    ON CONFLICT DO NOTHING;

    GET DIAGNOSTICS v_inserted_count = ROW_COUNT;
    RETURN v_inserted_count;
END;
$$;

ALTER FUNCTION public._dispatch_matching_job_notifications_internal(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public._dispatch_matching_job_notifications_internal(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_matching_workers_for_job(p_job_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT := auth.role();
    v_uid UUID := auth.uid();
    v_recruiter_id UUID;
BEGIN
    IF p_job_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT j.recruiter_id INTO v_recruiter_id FROM public.jobs j WHERE j.id = p_job_id;
    IF NOT FOUND THEN
        IF pg_trigger_depth() = 0 AND v_jwt_role = 'authenticated' THEN
            RAISE EXCEPTION 'Job not found' USING ERRCODE = 'P0002';
        END IF;
        RETURN 0;
    END IF;

    IF pg_trigger_depth() = 0 AND v_jwt_role IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL OR v_recruiter_id <> v_uid THEN
            RAISE EXCEPTION 'Only the owning recruiter or server can dispatch job notifications' USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN public._dispatch_matching_job_notifications_internal(p_job_id);
END;
$$;

ALTER FUNCTION public.notify_matching_workers_for_job(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.notify_matching_workers_for_job(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_matching_workers_for_job(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.handle_job_published_notifications()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.status <> 'PUBLISHED' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND (OLD.status = 'PUBLISHED' OR OLD.published_at IS NOT NULL) THEN
        RETURN NEW;
    END IF;

    BEGIN
        PERFORM public.notify_matching_workers_for_job(NEW.id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
        VALUES (NEW.recruiter_id, 'JOB_NOTIFICATION_DISPATCH_FAILED', 'jobs', NEW.id, jsonb_build_object('error', SQLSTATE));
    END;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_job_published_notifications() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_notify_job_published ON public.jobs;

CREATE TRIGGER trg_notify_job_published
AFTER INSERT OR UPDATE OF status ON public.jobs
FOR EACH ROW
EXECUTE FUNCTION public.handle_job_published_notifications();

-- 6. Event notification triggers (applications, interviews, messages, employment lifecycle)
CREATE OR REPLACE FUNCTION public.handle_application_submitted_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_recruiter_id UUID;
    v_job_title TEXT;
BEGIN
    BEGIN
        SELECT j.recruiter_id, j.title INTO v_recruiter_id, v_job_title FROM public.jobs j WHERE j.id = NEW.job_id;
        IF v_recruiter_id IS NOT NULL AND v_recruiter_id <> NEW.worker_id
           AND NOT EXISTS (
               SELECT 1 FROM public.user_blocks ub
               WHERE (ub.blocker_id = NEW.worker_id AND ub.blocked_user_id = v_recruiter_id)
                  OR (ub.blocker_id = v_recruiter_id AND ub.blocked_user_id = NEW.worker_id)
           ) THEN
            INSERT INTO public.notifications (user_id, notification_type, title, message, related_job_id)
            VALUES (v_recruiter_id, 'APPLICATION_SUBMITTED', 'New application received', 'A candidate applied for "' || LEFT(COALESCE(v_job_title, 'your job posting'), 120) || '".', NEW.job_id);
        END IF;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_application_submitted_notification() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_notify_application_submitted ON public.applications;
CREATE TRIGGER trg_notify_application_submitted AFTER INSERT ON public.applications FOR EACH ROW EXECUTE FUNCTION public.handle_application_submitted_notification();

CREATE OR REPLACE FUNCTION public.handle_interview_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_worker_id UUID;
    v_recruiter_id UUID;
    v_job_id UUID;
    v_job_title TEXT;
    v_app_status TEXT;
    v_notif_type TEXT;
    v_title TEXT;
BEGIN
    BEGIN
        SELECT a.worker_id, a.status, j.recruiter_id, j.id, j.title
        INTO v_worker_id, v_app_status, v_recruiter_id, v_job_id, v_job_title
        FROM public.applications a JOIN public.jobs j ON j.id = a.job_id WHERE a.id = NEW.application_id;

        IF v_worker_id IS NULL THEN RETURN NEW; END IF;
        IF TG_OP = 'UPDATE' AND NEW.status = 'CANCELLED' AND v_app_status IN ('WITHDRAWN', 'REJECTED') THEN RETURN NEW; END IF;
        IF EXISTS (SELECT 1 FROM public.user_blocks ub WHERE (ub.blocker_id = v_worker_id AND ub.blocked_user_id = v_recruiter_id) OR (ub.blocker_id = v_recruiter_id AND ub.blocked_user_id = v_worker_id)) THEN RETURN NEW; END IF;

        IF TG_OP = 'INSERT' THEN v_notif_type := 'INTERVIEW_SCHEDULED'; v_title := 'Interview scheduled';
        ELSIF NEW.status = 'CANCELLED' THEN v_notif_type := 'INTERVIEW_CANCELLED'; v_title := 'Interview cancelled';
        ELSIF NEW.status = 'COMPLETED' THEN v_notif_type := 'INTERVIEW_COMPLETED'; v_title := 'Interview completed';
        ELSE v_notif_type := 'INTERVIEW_RESCHEDULED'; v_title := 'Interview rescheduled';
        END IF;

        INSERT INTO public.notifications (user_id, notification_type, title, message, related_job_id)
        VALUES (v_worker_id, v_notif_type, v_title, v_title || ' for "' || LEFT(COALESCE(v_job_title, 'your application'), 120) || '".', v_job_id);
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_interview_notification() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_notify_interview_event ON public.interviews;
CREATE TRIGGER trg_notify_interview_event AFTER INSERT OR UPDATE OF status, scheduled_at, time_zone, interview_mode, meeting_link, location ON public.interviews FOR EACH ROW EXECUTE FUNCTION public.handle_interview_notification();

CREATE OR REPLACE FUNCTION public.handle_new_message_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_conv public.conversations%ROWTYPE;
    v_recipient_id UUID;
    v_job_title TEXT;
BEGIN
    BEGIN
        SELECT * INTO v_conv FROM public.conversations c WHERE c.id = NEW.conversation_id;
        IF NOT FOUND THEN RETURN NEW; END IF;
        v_recipient_id := CASE WHEN NEW.sender_id = v_conv.worker_id THEN v_conv.recruiter_id ELSE v_conv.worker_id END;
        IF v_recipient_id IS NULL OR v_recipient_id = NEW.sender_id THEN RETURN NEW; END IF;
        IF EXISTS (SELECT 1 FROM public.user_blocks ub WHERE (ub.blocker_id = v_conv.worker_id AND ub.blocked_user_id = v_conv.recruiter_id) OR (ub.blocker_id = v_conv.recruiter_id AND ub.blocked_user_id = v_conv.worker_id)) THEN RETURN NEW; END IF;

        SELECT j.title INTO v_job_title FROM public.jobs j WHERE j.id = v_conv.job_id;
        INSERT INTO public.notifications (user_id, notification_type, title, message, related_job_id)
        VALUES (v_recipient_id, 'NEW_MESSAGE', 'New message received', 'You received a new message regarding "' || LEFT(COALESCE(v_job_title, 'a job conversation'), 120) || '".', v_conv.job_id);
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_message_notification() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_notify_new_message ON public.messages;
CREATE TRIGGER trg_notify_new_message AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.handle_new_message_notification();

CREATE OR REPLACE FUNCTION public.handle_employment_lifecycle_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_job_title TEXT;
    v_target_user_id UUID;
    v_notif_type TEXT;
    v_title TEXT;
    v_message TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.employment_status IS NOT DISTINCT FROM OLD.employment_status THEN
        RETURN NEW;
    END IF;

    BEGIN
        IF EXISTS (SELECT 1 FROM public.user_blocks ub WHERE (ub.blocker_id = NEW.worker_id AND ub.blocked_user_id = NEW.recruiter_id) OR (ub.blocker_id = NEW.recruiter_id AND ub.blocked_user_id = NEW.worker_id)) THEN
            RETURN NEW;
        END IF;

        SELECT j.title INTO v_job_title FROM public.jobs j WHERE j.id = NEW.job_id;

        IF NEW.employment_status = 'OFFERED' THEN
            v_target_user_id := NEW.worker_id; v_notif_type := 'HIRING_OFFER_RECEIVED'; v_title := 'Hiring offer received';
            v_message := 'You received a hiring offer for "' || LEFT(COALESCE(v_job_title, 'a job'), 120) || '".';
        ELSIF NEW.employment_status = 'CONFIRMED' THEN
            v_target_user_id := NEW.recruiter_id; v_notif_type := 'HIRING_OFFER_CONFIRMED'; v_title := 'Hiring offer confirmed';
            v_message := 'An applicant confirmed your hiring offer for "' || LEFT(COALESCE(v_job_title, 'your job'), 120) || '".';
        ELSIF NEW.employment_status = 'JOINED' THEN
            v_target_user_id := CASE WHEN auth.uid() = NEW.recruiter_id THEN NEW.worker_id ELSE NEW.recruiter_id END;
            v_notif_type := 'EMPLOYMENT_JOINED'; v_title := 'Employment started';
            v_message := 'Employment status updated to JOINED for "' || LEFT(COALESCE(v_job_title, 'this role'), 120) || '".';
        ELSIF NEW.employment_status = 'COMPLETED' THEN
            v_target_user_id := CASE WHEN auth.uid() = NEW.recruiter_id THEN NEW.worker_id ELSE NEW.recruiter_id END;
            v_notif_type := 'EMPLOYMENT_COMPLETED'; v_title := 'Employment completed';
            v_message := 'Employment for "' || LEFT(COALESCE(v_job_title, 'this role'), 120) || '" was marked COMPLETED.';
        ELSIF NEW.employment_status = 'CANCELLED' THEN
            v_target_user_id := CASE WHEN auth.uid() = NEW.worker_id THEN NEW.recruiter_id ELSE NEW.worker_id END;
            v_notif_type := 'EMPLOYMENT_CANCELLED'; v_title := 'Hiring offer cancelled';
            v_message := 'The unjoined offer for "' || LEFT(COALESCE(v_job_title, 'this role'), 120) || '" was cancelled.';
        END IF;

        IF v_target_user_id IS NOT NULL THEN
            INSERT INTO public.notifications (user_id, notification_type, title, message, related_job_id)
            VALUES (v_target_user_id, v_notif_type, v_title, v_message, NEW.job_id);
        END IF;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_employment_lifecycle_notification() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_notify_employment_lifecycle ON public.employment_records;
CREATE TRIGGER trg_notify_employment_lifecycle AFTER INSERT OR UPDATE OF employment_status ON public.employment_records FOR EACH ROW EXECUTE FUNCTION public.handle_employment_lifecycle_notification();

-- 7. Supabase Realtime publication for public.notifications
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
        END IF;
    END IF;
END;
$$;



-- End 03_reconcile_019_notifications_realtime.sql

-- Begin 04_reconcile_020_storage_and_trust.sql
-- ============================================================================
-- WORKSPHERE: STAGE 4 — RECONCILE MIGRATION 020 (STORAGE & VERIFICATION)
-- Depends on: Stage 1 (public.is_users_blocked(uuid, uuid)) & Migrations 001–016
-- Note: Configures baseline private `verification-documents` (5 MB, docs/images)
--       and `avatars` (public, 2 MB). Level 3 video expansion stays in Stage 6 (022).
-- ============================================================================



-- 1. Extend verification_records & enforce integrity
ALTER TABLE public.verification_records
ADD COLUMN IF NOT EXISTS document_path TEXT,
ADD COLUMN IF NOT EXISTS document_name TEXT,
ADD COLUMN IF NOT EXISTS document_mime_type TEXT,
ADD COLUMN IF NOT EXISTS document_size BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.verification_records'::regclass
          AND conname = 'chk_verification_records_document_size'
    ) THEN
        ALTER TABLE public.verification_records
        ADD CONSTRAINT chk_verification_records_document_size
        CHECK (document_size IS NULL OR (document_size > 0 AND document_size <= 5242880));
    END IF;
END $$;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.verification_records FROM anon, authenticated;

DROP POLICY IF EXISTS "Admins can view verification records" ON public.verification_records;

CREATE POLICY "Admins can view verification records"
ON public.verification_records FOR SELECT
TO authenticated
USING (
    user_id <> (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
);

CREATE OR REPLACE FUNCTION public.protect_verification_record_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF OLD.verification_status IN ('VERIFIED', 'REJECTED', 'EXPIRED')
       AND NEW.document_path IS DISTINCT FROM OLD.document_path THEN
        RAISE EXCEPTION 'Verification document path cannot be altered once review status is %', OLD.verification_status
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.protect_verification_record_integrity() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_protect_verification_record_integrity ON public.verification_records;

CREATE TRIGGER trg_protect_verification_record_integrity
BEFORE UPDATE ON public.verification_records
FOR EACH ROW
EXECUTE FUNCTION public.protect_verification_record_integrity();

-- 2. Private storage bucket: verification-documents
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'verification-documents',
    'verification-documents',
    FALSE,
    5242880,
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Users can upload verification docs for own pending records" ON storage.objects;

CREATE POLICY "Users can upload verification docs for own pending records"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 2
    AND length(split_part(name, '/', 3)) > 0
    AND EXISTS (
        SELECT 1
        FROM public.verification_records vr
        WHERE vr.id::text = (storage.foldername(storage.objects.name))[2]
          AND vr.user_id = (SELECT auth.uid())
          AND vr.verification_status = 'PENDING'
          AND vr.document_path IS NULL
    )
);

DROP POLICY IF EXISTS "Users can view own active verification documents" ON storage.objects;

CREATE POLICY "Users can view own active verification documents"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 2
    AND length(split_part(name, '/', 3)) > 0
    AND EXISTS (
        SELECT 1
        FROM public.verification_records vr
        WHERE vr.id::text = (storage.foldername(storage.objects.name))[2]
          AND vr.user_id = (SELECT auth.uid())
          AND vr.document_path = storage.objects.name
          AND (
              vr.verification_status = 'PENDING'
              OR (vr.verification_status = 'VERIFIED' AND (vr.expires_at IS NULL OR vr.expires_at > NOW()))
          )
    )
);

DROP POLICY IF EXISTS "Admins can review verification documents" ON storage.objects;

CREATE POLICY "Admins can review verification documents"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'verification-documents'
    AND array_length(storage.foldername(name), 1) = 2
    AND length(split_part(name, '/', 3)) > 0
    AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'ADMIN'
    )
    AND EXISTS (
        SELECT 1
        FROM public.verification_records vr
        WHERE vr.id::text = (storage.foldername(storage.objects.name))[2]
          AND vr.user_id::text = (storage.foldername(storage.objects.name))[1]
          AND vr.document_path = storage.objects.name
          AND vr.user_id <> (SELECT auth.uid())
    )
);

-- 3. Harden resume access policies with mutual blocking (preserves 016 intact)
DROP POLICY IF EXISTS "Recruiters can view resumes shared through applications" ON public.resumes;

CREATE POLICY "Recruiters can view resumes shared through applications"
ON public.resumes FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.resume_id = resumes.id
          AND j.recruiter_id = (SELECT auth.uid())
          AND a.status <> 'WITHDRAWN'
          AND NOT public.is_users_blocked(j.recruiter_id, a.worker_id)
    )
);

DROP POLICY IF EXISTS "Recruiters can view resume files shared through applications" ON storage.objects;

CREATE POLICY "Recruiters can view resume files shared through applications"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'resumes'
    AND array_length(storage.foldername(name), 1) = 1
    AND length(split_part(name, '/', 2)) > 0
    AND EXISTS (
        SELECT 1
        FROM public.resumes r
        JOIN public.applications a ON a.resume_id = r.id
        JOIN public.jobs j ON j.id = a.job_id
        WHERE r.storage_path = storage.objects.name
          AND r.worker_id = a.worker_id
          AND (storage.foldername(storage.objects.name))[1] = r.worker_id::text
          AND j.recruiter_id = (SELECT auth.uid())
          AND a.status <> 'WITHDRAWN'
          AND NOT public.is_users_blocked(j.recruiter_id, a.worker_id)
    )
);

-- 4. Avatars bucket & avatar_url validation trigger
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'avatars',
    'avatars',
    TRUE,
    2097152,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = TRUE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public can view profile avatars" ON storage.objects;
CREATE POLICY "Public can view profile avatars"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'avatars' AND array_length(storage.foldername(name), 1) = 1 AND length(split_part(name, '/', 2)) > 0);

DROP POLICY IF EXISTS "Users can upload own avatar" ON storage.objects;
CREATE POLICY "Users can upload own avatar"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1 AND length(split_part(name, '/', 2)) > 0);

DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;
CREATE POLICY "Users can update own avatar"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1)
WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1 AND length(split_part(name, '/', 2)) > 0);

DROP POLICY IF EXISTS "Users can delete own avatar" ON storage.objects;
CREATE POLICY "Users can delete own avatar"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1);

CREATE OR REPLACE FUNCTION public.validate_profile_avatar_url()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.avatar_url IS NOT NULL THEN
        NEW.avatar_url := NULLIF(BTRIM(NEW.avatar_url), '');
        IF NEW.avatar_url IS NOT NULL THEN
            IF NEW.avatar_url !~* '^https?://' THEN
                RAISE EXCEPTION 'avatar_url must use http:// or https://' USING ERRCODE = '22023';
            END IF;
            IF NEW.avatar_url ~* '/storage/v1/(?:object|render/image)/(?:public|sign|authenticated)/(?:resumes|verification-documents)/' THEN
                RAISE EXCEPTION 'avatar_url cannot reference private storage buckets' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_profile_avatar_url() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_validate_profile_avatar_url ON public.profiles;

CREATE TRIGGER trg_validate_profile_avatar_url
BEFORE INSERT OR UPDATE OF avatar_url ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.validate_profile_avatar_url();



-- End 04_reconcile_020_storage_and_trust.sql

-- Begin 05_reconcile_021_support_and_remaining.sql
-- ============================================================================
-- WORKSPHERE: STAGE 5 — RECONCILE MIGRATION 021 (SUPPORT & REMAINING GAPS)
-- Depends on: Stages 1–4 (`_dispatch_matching_job_notifications_internal` from 019)
--
-- Handles overlapping 004 schema safely:
--   - `public.countries.default_timezone` already exists from Migration 004.
--     This script populates unambiguous single-zone countries ONLY WHERE
--     `default_timezone IS NULL`, preserving any existing live timezones.
-- ============================================================================



-- 1. Recruiter access to applicant profile & summary RPCs
CREATE OR REPLACE FUNCTION public.get_application_applicant_profile(
    p_application_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_app public.applications%ROWTYPE;
    v_recruiter_id UUID;
    v_profile public.profiles%ROWTYPE;
    v_wp public.worker_profiles%ROWTYPE;
    v_avail RECORD;
    v_skills JSONB;
    v_interests JSONB;
    v_is_visible BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    IF p_application_id IS NULL THEN
        RAISE EXCEPTION 'Application ID is required' USING ERRCODE = '22023';
    END IF;

    SELECT a.* INTO v_app FROM public.applications a WHERE a.id = p_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT j.recruiter_id INTO v_recruiter_id FROM public.jobs j WHERE j.id = v_app.job_id;
    IF v_recruiter_id IS NULL OR v_recruiter_id <> v_uid THEN
        RAISE EXCEPTION 'Only the owning recruiter can view this applicant profile' USING ERRCODE = '42501';
    END IF;

    IF v_app.status = 'WITHDRAWN' THEN
        RAISE EXCEPTION 'Applicant profile access is restricted for withdrawn applications' USING ERRCODE = '42501';
    END IF;

    IF public.is_users_blocked(v_uid, v_app.worker_id) THEN
        RAISE EXCEPTION 'Applicant profile access restricted due to mutual block' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_profile FROM public.profiles p WHERE p.id = v_app.worker_id;
    SELECT * INTO v_wp FROM public.worker_profiles wp WHERE wp.user_id = v_app.worker_id;

    v_is_visible := COALESCE(v_wp.profile_visibility, TRUE);

    SELECT wa.availability_status, wa.available_from, wa.available_until, wa.preferred_days, wa.preferred_hours
    INTO v_avail
    FROM public.worker_availability wa
    WHERE wa.worker_id = v_app.worker_id
    ORDER BY wa.updated_at DESC NULLS LAST
    LIMIT 1;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'skill_id', s.id,
                'name', s.name,
                'category', s.category,
                'skill_level', us.skill_level,
                'years_experience', us.years_experience
            ) ORDER BY s.name
        ),
        '[]'::jsonb
    )
    INTO v_skills
    FROM public.user_skills us
    JOIN public.skills s ON s.id = us.skill_id
    WHERE us.user_id = v_app.worker_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object('interest_id', i.id, 'name', i.name, 'category', i.category)
            ORDER BY i.name
        ),
        '[]'::jsonb
    )
    INTO v_interests
    FROM public.user_interests ui
    JOIN public.interests i ON i.id = ui.interest_id
    WHERE ui.user_id = v_app.worker_id;

    RETURN jsonb_build_object(
        'application_id', v_app.id,
        'worker_id', v_app.worker_id,
        'full_name', NULLIF(BTRIM(COALESCE(v_profile.full_name, '')), ''),
        'avatar_url', CASE WHEN v_is_visible THEN v_profile.avatar_url ELSE NULL END,
        'country_code', CASE WHEN v_is_visible THEN v_profile.country_code ELSE NULL END,
        'profile_visibility', v_is_visible,
        'bio', CASE WHEN v_is_visible THEN v_wp.bio ELSE NULL END,
        'experience_years', v_wp.experience_years,
        'preferred_job_types', COALESCE(to_jsonb(v_wp.preferred_job_types), '[]'::jsonb),
        'preferred_country', CASE WHEN v_is_visible THEN v_wp.preferred_country ELSE NULL END,
        'preferred_city', CASE WHEN v_is_visible THEN v_wp.preferred_city ELSE NULL END,
        'willing_to_relocate', v_wp.willing_to_relocate,
        'availability_status', COALESCE(v_avail.availability_status, v_wp.availability_status),
        'preferred_days', COALESCE(to_jsonb(v_avail.preferred_days), '[]'::jsonb),
        'preferred_hours', v_avail.preferred_hours,
        'skills', v_skills,
        'interests', CASE WHEN v_is_visible THEN v_interests ELSE '[]'::jsonb END
    );
END;
$$;

ALTER FUNCTION public.get_application_applicant_profile(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_application_applicant_profile(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_application_applicant_profile(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_recruiter_applicants_summary(
    p_job_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (
    application_id UUID,
    worker_id UUID,
    full_name TEXT,
    avatar_url TEXT,
    experience_years NUMERIC,
    availability_status TEXT,
    skills JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        a.id AS application_id,
        a.worker_id,
        NULLIF(BTRIM(COALESCE(p.full_name, '')), '') AS full_name,
        CASE WHEN COALESCE(wp.profile_visibility, TRUE) THEN p.avatar_url ELSE NULL END AS avatar_url,
        wp.experience_years,
        COALESCE(wa.availability_status, wp.availability_status) AS availability_status,
        COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'skill_id', s.id,
                    'name', s.name,
                    'category', s.category,
                    'skill_level', us.skill_level
                ) ORDER BY s.name
            )
            FROM public.user_skills us
            JOIN public.skills s ON s.id = us.skill_id
            WHERE us.user_id = a.worker_id
        ), '[]'::jsonb) AS skills
    FROM public.applications a
    JOIN public.jobs j ON j.id = a.job_id
    LEFT JOIN public.profiles p ON p.id = a.worker_id
    LEFT JOIN public.worker_profiles wp ON wp.user_id = a.worker_id
    LEFT JOIN LATERAL (
        SELECT wa_in.availability_status
        FROM public.worker_availability wa_in
        WHERE wa_in.worker_id = a.worker_id
        ORDER BY wa_in.updated_at DESC NULLS LAST
        LIMIT 1
    ) wa ON TRUE
    WHERE j.recruiter_id = v_uid
      AND a.status <> 'WITHDRAWN'
      AND (p_job_ids IS NULL OR a.job_id = ANY(p_job_ids))
      AND NOT EXISTS (
          SELECT 1
          FROM public.user_blocks ub
          WHERE (ub.blocker_id = v_uid AND ub.blocked_user_id = a.worker_id)
             OR (ub.blocker_id = a.worker_id AND ub.blocked_user_id = v_uid)
      );
END;
$$;

ALTER FUNCTION public.get_recruiter_applicants_summary(UUID[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_recruiter_applicants_summary(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_recruiter_applicants_summary(UUID[]) TO authenticated;

-- 2. Worker-facing public recruiter summary RPC
CREATE OR REPLACE FUNCTION public.get_public_job_recruiter_summary(
    p_job_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_job public.jobs%ROWTYPE;
    v_rp public.recruiter_profiles%ROWTYPE;
    v_completed_hires INTEGER := 0;
    v_review_count INTEGER := 0;
    v_avg_rating NUMERIC(3,2);
    v_recent_reviews JSONB := '[]'::jsonb;
BEGIN
    IF p_job_id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_job FROM public.jobs j WHERE j.id = p_job_id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_job.status <> 'PUBLISHED' THEN
        IF v_uid IS NULL OR (
            v_uid <> v_job.recruiter_id
            AND NOT EXISTS (
                SELECT 1 FROM public.applications a
                WHERE a.job_id = v_job.id AND a.worker_id = v_uid
            )
        ) THEN
            RETURN NULL;
        END IF;
    END IF;

    IF v_uid IS NOT NULL AND v_uid <> v_job.recruiter_id THEN
        IF EXISTS (
            SELECT 1 FROM public.user_blocks ub
            WHERE (ub.blocker_id = v_uid AND ub.blocked_user_id = v_job.recruiter_id)
               OR (ub.blocker_id = v_job.recruiter_id AND ub.blocked_user_id = v_uid)
        ) THEN
            RETURN jsonb_build_object('blocked', TRUE);
        END IF;
    END IF;

    SELECT * INTO v_rp FROM public.recruiter_profiles rp WHERE rp.user_id = v_job.recruiter_id;

    SELECT COUNT(*) INTO v_completed_hires
    FROM public.employment_records er
    WHERE er.recruiter_id = v_job.recruiter_id AND er.employment_status = 'COMPLETED';

    SELECT COUNT(*), ROUND(AVG(r.rating)::numeric, 2)
    INTO v_review_count, v_avg_rating
    FROM public.reviews r
    WHERE r.reviewee_id = v_job.recruiter_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object('id', rev.id, 'rating', rev.rating, 'comment', rev.comment, 'created_at', rev.created_at)
        ),
        '[]'::jsonb
    )
    INTO v_recent_reviews
    FROM (
        SELECT r.id, r.rating, r.comment, r.created_at
        FROM public.reviews r
        WHERE r.reviewee_id = v_job.recruiter_id
        ORDER BY r.created_at DESC
        LIMIT 5
    ) rev;

    RETURN jsonb_build_object(
        'blocked', FALSE,
        'recruiter_type', COALESCE(v_rp.recruiter_type, 'INDIVIDUAL'),
        'business_name', v_rp.business_name,
        'description', v_rp.description,
        'country_code', v_rp.country_code,
        'city', v_rp.city,
        'website', v_rp.website,
        'verification_status', COALESCE(v_rp.verification_status, 'UNVERIFIED'),
        'completed_hires_count', v_completed_hires,
        'review_count', v_review_count,
        'average_rating', v_avg_rating,
        'recent_reviews', v_recent_reviews
    );
END;
$$;

ALTER FUNCTION public.get_public_job_recruiter_summary(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_public_job_recruiter_summary(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_job_recruiter_summary(UUID) TO anon, authenticated;

-- 3. Job translations update/delete integrity
ALTER TABLE public.job_translations
ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.protect_job_translation_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.job_id IS DISTINCT FROM OLD.job_id THEN
        RAISE EXCEPTION 'Job translation job_id cannot be reassigned' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.protect_job_translation_integrity() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_protect_job_translation_integrity ON public.job_translations;

CREATE TRIGGER trg_protect_job_translation_integrity
BEFORE UPDATE ON public.job_translations
FOR EACH ROW
EXECUTE FUNCTION public.protect_job_translation_integrity();

DROP POLICY IF EXISTS "Recruiters can update translations of own jobs" ON public.job_translations;

CREATE POLICY "Recruiters can update translations of own jobs"
ON public.job_translations FOR UPDATE
TO authenticated
USING (EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_translations.job_id AND j.recruiter_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_translations.job_id AND j.recruiter_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS "Recruiters can delete translations of own jobs" ON public.job_translations;

CREATE POLICY "Recruiters can delete translations of own jobs"
ON public.job_translations FOR DELETE
TO authenticated
USING (EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_translations.job_id AND j.recruiter_id = (SELECT auth.uid())));

-- 4. Support requests ticketing table
CREATE TABLE IF NOT EXISTS public.support_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    contact_name TEXT NOT NULL,
    reply_email TEXT NOT NULL,
    topic TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
    admin_notes TEXT,
    resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (CHAR_LENGTH(BTRIM(topic)) BETWEEN 2 AND 80),
    CHECK (CHAR_LENGTH(BTRIM(contact_name)) BETWEEN 2 AND 120),
    CHECK (CHAR_LENGTH(BTRIM(reply_email)) BETWEEN 5 AND 160),
    CHECK (CHAR_LENGTH(BTRIM(subject)) BETWEEN 5 AND 160),
    CHECK (CHAR_LENGTH(BTRIM(message)) BETWEEN 20 AND 3000)
);

CREATE INDEX IF NOT EXISTS idx_support_requests_user ON public.support_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_requests_status ON public.support_requests(status, created_at DESC);

ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.support_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.support_requests TO authenticated;

DROP POLICY IF EXISTS "Users can view own support requests" ON public.support_requests;
CREATE POLICY "Users can view own support requests"
ON public.support_requests FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Admins can view all support requests" ON public.support_requests;
CREATE POLICY "Admins can view all support requests"
ON public.support_requests FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'ADMIN'));

DROP POLICY IF EXISTS "Users can submit own support requests" ON public.support_requests;
CREATE POLICY "Users can submit own support requests"
ON public.support_requests FOR INSERT TO authenticated
WITH CHECK (
    user_id = (SELECT auth.uid())
    AND status = 'OPEN'
    AND admin_notes IS NULL
    AND resolved_by IS NULL
    AND resolved_at IS NULL
);

-- 5. Initial job vacancy INSERT integrity guard
CREATE OR REPLACE FUNCTION public.guard_initial_job_vacancy_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF COALESCE(NEW.filled_vacancies, 0) <> 0 OR NEW.status = 'FILLED' THEN
            RAISE EXCEPTION 'New jobs must start with zero filled vacancies and non-FILLED status'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_initial_job_vacancy_count() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_guard_initial_job_vacancy_count ON public.jobs;

CREATE TRIGGER trg_guard_initial_job_vacancy_count
BEFORE INSERT ON public.jobs
FOR EACH ROW
EXECUTE FUNCTION public.guard_initial_job_vacancy_count();

-- 6. Failed job notification reconciliation RPC
CREATE INDEX IF NOT EXISTS idx_audit_logs_job_notif_dispatch
ON public.audit_logs (entity_type, action, entity_id, created_at DESC)
WHERE entity_type = 'jobs'
  AND action IN (
      'JOB_NOTIFICATION_DISPATCH_FAILED',
      'JOB_NOTIFICATION_RECONCILED',
      'JOB_NOTIFICATION_RECONCILE_FAILED',
      'JOB_NOTIFICATION_RECONCILE_EXHAUSTED'
  );

CREATE OR REPLACE FUNCTION public.reconcile_failed_job_notifications(
    p_limit INTEGER DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT := auth.role();
    v_uid UUID := auth.uid();
    v_safe_limit INTEGER := GREATEST(1, LEAST(100, COALESCE(p_limit, 25)));
    v_max_attempts CONSTANT INTEGER := 3;
    v_rec RECORD;
    v_notified INTEGER := 0;
    v_processed_jobs INTEGER := 0;
    v_total_notified INTEGER := 0;
    v_failed_retries INTEGER := 0;
    v_exhausted_jobs INTEGER := 0;
    v_err_state TEXT;
    v_next_attempt INTEGER;
BEGIN
    IF v_jwt_role IS DISTINCT FROM 'service_role' THEN
        IF v_jwt_role IS DISTINCT FROM 'authenticated'
           OR v_uid IS NULL
           OR NOT EXISTS (
               SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_uid AND ur.role = 'ADMIN'
           ) THEN
            RAISE EXCEPTION 'Administrator or server authorization required to reconcile notifications'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('worksphere_reconcile_failed_job_notifications'));

    FOR v_rec IN
        WITH latest_failures AS (
            SELECT DISTINCT ON (al.entity_id) al.entity_id AS job_id, al.created_at AS failed_at
            FROM public.audit_logs al
            WHERE al.action = 'JOB_NOTIFICATION_DISPATCH_FAILED'
              AND al.entity_type = 'jobs'
              AND al.entity_id IS NOT NULL
            ORDER BY al.entity_id, al.created_at DESC
        ),
        pending_failures AS (
            SELECT
                lf.job_id,
                lf.failed_at,
                (
                    SELECT COUNT(*)::integer
                    FROM public.audit_logs al_fail
                    WHERE al_fail.action = 'JOB_NOTIFICATION_RECONCILE_FAILED'
                      AND al_fail.entity_type = 'jobs'
                      AND al_fail.entity_id = lf.job_id
                      AND al_fail.created_at >= lf.failed_at
                ) AS attempt_count
            FROM latest_failures lf
            WHERE NOT EXISTS (
                SELECT 1
                FROM public.audit_logs al_done
                WHERE al_done.action IN ('JOB_NOTIFICATION_RECONCILED', 'JOB_NOTIFICATION_RECONCILE_EXHAUSTED')
                  AND al_done.entity_type = 'jobs'
                  AND al_done.entity_id = lf.job_id
                  AND al_done.created_at >= lf.failed_at
            )
        )
        SELECT pf.job_id, pf.failed_at, pf.attempt_count
        FROM pending_failures pf
        WHERE pf.attempt_count < v_max_attempts
        ORDER BY pf.attempt_count ASC, pf.failed_at ASC, pf.job_id ASC
        LIMIT v_safe_limit
    LOOP
        v_processed_jobs := v_processed_jobs + 1;
        v_err_state := NULL;

        BEGIN
            SELECT public._dispatch_matching_job_notifications_internal(v_rec.job_id) INTO v_notified;
            v_total_notified := v_total_notified + COALESCE(v_notified, 0);

            INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
            VALUES (
                v_uid,
                'JOB_NOTIFICATION_RECONCILED',
                'jobs',
                v_rec.job_id,
                jsonb_build_object('notified_count', COALESCE(v_notified, 0), 'failed_at', v_rec.failed_at, 'attempt', v_rec.attempt_count + 1)
            );
        EXCEPTION WHEN OTHERS THEN
            v_err_state := SQLSTATE;
            v_failed_retries := v_failed_retries + 1;
        END;

        IF v_err_state IS NOT NULL THEN
            v_next_attempt := v_rec.attempt_count + 1;
            INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
            VALUES (
                v_uid,
                'JOB_NOTIFICATION_RECONCILE_FAILED',
                'jobs',
                v_rec.job_id,
                jsonb_build_object('error', v_err_state, 'failed_at', v_rec.failed_at, 'attempt', v_next_attempt)
            );

            IF v_next_attempt >= v_max_attempts THEN
                v_exhausted_jobs := v_exhausted_jobs + 1;
                INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
                VALUES (
                    v_uid,
                    'JOB_NOTIFICATION_RECONCILE_EXHAUSTED',
                    'jobs',
                    v_rec.job_id,
                    jsonb_build_object('last_error', v_err_state, 'failed_at', v_rec.failed_at, 'attempts', v_next_attempt)
                );
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'processed_jobs', v_processed_jobs,
        'total_notified', v_total_notified,
        'failed_retries', v_failed_retries,
        'exhausted_jobs', v_exhausted_jobs
    );
END;
$$;

ALTER FUNCTION public.reconcile_failed_job_notifications(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reconcile_failed_job_notifications(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_failed_job_notifications(INTEGER) TO authenticated, service_role;

-- 7. Safe single-zone country timezone completion (preserves any non-null live overrides)
DO $$
DECLARE
    v_tz_mappings CONSTANT jsonb := '[
        ["AE", "Asia/Dubai"], ["AT", "Europe/Vienna"], ["BD", "Asia/Dhaka"],
        ["BE", "Europe/Brussels"], ["BH", "Asia/Bahrain"], ["BO", "America/La_Paz"],
        ["CH", "Europe/Zurich"], ["CO", "America/Bogota"], ["CZ", "Europe/Prague"],
        ["DE", "Europe/Berlin"], ["DK", "Europe/Copenhagen"], ["EG", "Africa/Cairo"],
        ["FI", "Europe/Helsinki"], ["FR", "Europe/Paris"], ["GB", "Europe/London"],
        ["GR", "Europe/Athens"], ["HK", "Asia/Hong_Kong"], ["HU", "Europe/Budapest"],
        ["IE", "Europe/Dublin"], ["IL", "Asia/Jerusalem"], ["IN", "Asia/Kolkata"],
        ["IT", "Europe/Rome"], ["JO", "Asia/Amman"], ["JP", "Asia/Tokyo"],
        ["KE", "Africa/Nairobi"], ["KR", "Asia/Seoul"], ["KW", "Asia/Kuwait"],
        ["LB", "Asia/Beirut"], ["LK", "Asia/Colombo"], ["MY", "Asia/Kuala_Lumpur"],
        ["NG", "Africa/Lagos"], ["NL", "Europe/Amsterdam"], ["NO", "Europe/Oslo"],
        ["NP", "Asia/Kathmandu"], ["NZ", "Pacific/Auckland"], ["OM", "Asia/Muscat"],
        ["PE", "America/Lima"], ["PH", "Asia/Manila"], ["PK", "Asia/Karachi"],
        ["PL", "Europe/Warsaw"], ["PY", "America/Asuncion"], ["QA", "Asia/Qatar"],
        ["RO", "Europe/Bucharest"], ["SA", "Asia/Riyadh"], ["SE", "Europe/Stockholm"],
        ["SG", "Asia/Singapore"], ["TH", "Asia/Bangkok"], ["TR", "Europe/Istanbul"],
        ["TW", "Asia/Taipei"], ["UY", "America/Montevideo"], ["VN", "Asia/Ho_Chi_Minh"],
        ["ZA", "Africa/Johannesburg"]
    ]'::jsonb;
    v_existing_diff BIGINT := 0;
BEGIN
    SELECT COUNT(*)
    INTO v_existing_diff
    FROM public.countries c
    JOIN (
        SELECT elem ->> 0 AS cc, elem ->> 1 AS tz
        FROM jsonb_array_elements(v_tz_mappings) AS elem
    ) m ON c.country_code = m.cc
    WHERE c.default_timezone IS NOT NULL
      AND BTRIM(c.default_timezone) <> ''
      AND c.default_timezone IS DISTINCT FROM m.tz;

    IF v_existing_diff > 0 THEN
        RAISE NOTICE 'Preserved % existing non-null country default_timezone value(s) that differ from 021 seed defaults.', v_existing_diff;
    END IF;

    UPDATE public.countries c
    SET default_timezone = m.tz
    FROM (
        SELECT elem ->> 0 AS cc, elem ->> 1 AS tz
        FROM jsonb_array_elements(v_tz_mappings) AS elem
    ) m
    WHERE c.country_code = m.cc
      AND (c.default_timezone IS NULL OR BTRIM(c.default_timezone) = '');
END;
$$;



-- End 05_reconcile_021_support_and_remaining.sql

-- Begin 023_combined_recruiter_verification.sql
-- Combined recruiter application. Requires reviewed migrations 017–021.

ALTER TABLE public.verification_records DROP CONSTRAINT IF EXISTS verification_records_verification_status_check;
ALTER TABLE public.verification_records ADD CONSTRAINT verification_records_verification_status_check
 CHECK (verification_status IN ('PENDING','VERIFIED','CHANGES_REQUESTED','REJECTED','EXPIRED'));
ALTER TABLE public.recruiter_profiles DROP CONSTRAINT IF EXISTS recruiter_profiles_verification_status_check;
ALTER TABLE public.recruiter_profiles ADD CONSTRAINT recruiter_profiles_verification_status_check
 CHECK (verification_status IS NOT NULL AND verification_status IN ('UNVERIFIED','PENDING','VERIFIED','CHANGES_REQUESTED','REJECTED','EXPIRED'));


-- ----------------------------------------------------------------------------
-- 1. ADDITIVE LEVEL-WISE METADATA ON public.verification_records
-- ----------------------------------------------------------------------------
ALTER TABLE public.verification_records
ADD COLUMN IF NOT EXISTS verification_level SMALLINT,
ADD COLUMN IF NOT EXISTS submission_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
ADD COLUMN IF NOT EXISTS admin_notes TEXT,
ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS evidence_files JSONB NOT NULL DEFAULT '[]'::jsonb,
ADD COLUMN IF NOT EXISTS reverification_due_at TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.verification_records'::regclass
          AND conname = 'chk_verification_records_level'
    ) THEN
        ALTER TABLE public.verification_records
        ADD CONSTRAINT chk_verification_records_level
        CHECK (verification_level IS NULL OR verification_level IN (1, 2, 3));
    END IF;

    -- Guard against storing raw sensitive government ID numbers inside mock/dev metadata
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.verification_records'::regclass
          AND conname = 'chk_verification_records_no_raw_kyc_pii'
    ) THEN
        ALTER TABLE public.verification_records
        ADD CONSTRAINT chk_verification_records_no_raw_kyc_pii
        CHECK (
            NOT (submission_payload ? 'aadhaar_number')
            AND NOT (submission_payload ? 'pan_number')
            AND NOT (submission_payload ? 'aadhaarNumber')
            AND NOT (submission_payload ? 'panNumber')
            AND NOT (submission_payload ? 'aadhaar')
            AND NOT (submission_payload ? 'pan')
            AND NOT (submission_payload ? 'biometric_template')
        );
    END IF;

    -- Ensure Level 1 cannot claim live UIDAI/PAN/biometric integration while providers remain MOCK / SIMULATED
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.verification_records'::regclass
          AND conname = 'chk_verification_records_l1_provider_mode'
    ) THEN
        ALTER TABLE public.verification_records
        ADD CONSTRAINT chk_verification_records_l1_provider_mode
        CHECK (
            verification_type <> 'RECRUITER_LEVEL_1_IDENTITY'
            OR submission_payload = '{}'::jsonb
            OR (
                submission_payload->>'providerMode' = 'MOCK_SIMULATED'
                AND COALESCE(submission_payload->>'aadhaarProviderStatus', '') LIKE 'MOCK / SIMULATED%'
                AND COALESCE(submission_payload->>'panProviderStatus', '') LIKE 'MOCK / SIMULATED%'
                AND COALESCE(submission_payload->>'selfieLivenessStatus', '') LIKE 'MOCK / SIMULATED%'
            )
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.verification_records'::regclass
          AND conname = 'chk_verification_records_evidence_array'
    ) THEN
        ALTER TABLE public.verification_records
        ADD CONSTRAINT chk_verification_records_evidence_array
        CHECK (jsonb_typeof(evidence_files) = 'array');
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_verification_user_type_status
ON public.verification_records(user_id, verification_type, verification_status, created_at DESC);

-- Prevent modification of ownership, type, submission_payload, or evidence_files once reviewed
CREATE OR REPLACE FUNCTION public.protect_verification_record_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'Verification record ownership (user_id) cannot be reassigned.'
            USING ERRCODE = '42501';
    END IF;

    IF (OLD.verification_status IN ('VERIFIED', 'REJECTED', 'EXPIRED', 'CHANGES_REQUESTED')
       OR (OLD.verification_type = 'COMBINED_RECRUITER_VERIFICATION' AND OLD.submission_payload->>'evidenceUploadComplete' = 'true'))
       AND (
           NEW.document_path IS DISTINCT FROM OLD.document_path
           OR NEW.evidence_files IS DISTINCT FROM OLD.evidence_files
           OR NEW.submission_payload IS DISTINCT FROM OLD.submission_payload
           OR NEW.verification_type IS DISTINCT FROM OLD.verification_type
           OR NEW.verification_level IS DISTINCT FROM OLD.verification_level
       ) THEN
        RAISE EXCEPTION 'Verification evidence and type cannot be altered once review status is %', OLD.verification_status
            USING ERRCODE = '42501';
    END IF;
    IF NEW.verification_type = 'COMBINED_RECRUITER_VERIFICATION'
      AND NEW.verification_status = 'VERIFIED'
      AND NEW.submission_payload->>'evidenceUploadComplete' IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'Incomplete application cannot be approved' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.protect_verification_record_integrity() OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_protect_verification_record_integrity ON public.verification_records;

CREATE TRIGGER trg_protect_verification_record_integrity
BEFORE UPDATE ON public.verification_records
FOR EACH ROW
EXECUTE FUNCTION public.protect_verification_record_integrity();

-- ----------------------------------------------------------------------------
-- 2. PRIVATE STORAGE BUCKET & RLS FOR LEVEL 1–3 EVIDENCE
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'verification-documents',
    'verification-documents',
    FALSE,
    5242880, -- 5 MB per evidence file
    ARRAY[
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp',
        'video/mp4',
        'video/webm'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Policy 1: Users upload private evidence only under {auth.uid()}/{pending_record_id}/{filename}.
-- Allows 1 primary file (`document_path IS NULL`) on Level 1/2, or up to 5 evidence objects
-- on Level 3 (office photos + short walkthrough video) while verification_status = 'PENDING'.
DROP POLICY IF EXISTS "Users can upload verification docs for own pending records" ON storage.objects;

CREATE POLICY "Users can upload verification docs for own pending records"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 2
    AND length(split_part(name, '/', 3)) > 0
    AND EXISTS (
        SELECT 1
        FROM public.verification_records vr
        WHERE vr.id::text = (storage.foldername(storage.objects.name))[2]
          AND vr.user_id = (SELECT auth.uid())
          AND vr.verification_status = 'PENDING'
          AND (
              (vr.verification_type = 'COMBINED_RECRUITER_VERIFICATION'
               AND vr.submission_payload->>'evidenceUploadComplete' = 'false'
               AND EXISTS (SELECT 1 FROM jsonb_array_elements(vr.submission_payload->'manifest') m
                           WHERE m->>'path' = storage.objects.name))
              OR (vr.verification_type <> 'COMBINED_RECRUITER_VERIFICATION' AND vr.document_path IS NULL)
              OR (
                  vr.verification_type = 'RECRUITER_LEVEL_3_PHYSICAL'
                  AND jsonb_array_length(COALESCE(vr.evidence_files, '[]'::jsonb)) < 5
              )
          )
    )
);

-- Policy 2: Users view own attached evidence while PENDING or active unexpired VERIFIED.
DROP POLICY IF EXISTS "Users can view own active verification documents" ON storage.objects;

CREATE POLICY "Users can view own active verification documents"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 2
    AND length(split_part(name, '/', 3)) > 0
    AND EXISTS (
        SELECT 1
        FROM public.verification_records vr
        WHERE vr.id::text = (storage.foldername(storage.objects.name))[2]
          AND vr.user_id = (SELECT auth.uid())
          AND (
              vr.document_path = storage.objects.name
              OR EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(COALESCE(vr.evidence_files, '[]'::jsonb)) ef
                  WHERE ef->>'path' = storage.objects.name
              )
          )
          AND (
              vr.verification_status = 'PENDING'
              OR (
                  vr.verification_status = 'VERIFIED'
                  AND (vr.expires_at IS NULL OR vr.expires_at > NOW())
              )
          )
    )
);

-- Policy 3: Authorized ADMIN users (not the applicant) view attached verification evidence.
DROP POLICY IF EXISTS "Admins can review verification documents" ON storage.objects;

CREATE POLICY "Admins can review verification documents"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'verification-documents'
    AND array_length(storage.foldername(name), 1) = 2
    AND length(split_part(name, '/', 3)) > 0
    AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
    AND EXISTS (
        SELECT 1
        FROM public.verification_records vr
        WHERE vr.id::text = (storage.foldername(storage.objects.name))[2]
          AND vr.user_id::text = (storage.foldername(storage.objects.name))[1]
          AND vr.user_id <> (SELECT auth.uid())
          AND (
              vr.document_path = storage.objects.name
              OR EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(COALESCE(vr.evidence_files, '[]'::jsonb)) ef
                  WHERE ef->>'path' = storage.objects.name
              )
          )
    )
);

-- ----------------------------------------------------------------------------
-- 3. THREE-LEVEL RECRUITER VERIFICATION HELPER & JOB GATING
-- ----------------------------------------------------------------------------
-- Internal non-exposed verification check used by triggers & public wrapper.
-- Never callable directly via PostgREST or unprivileged roles.
CREATE OR REPLACE FUNCTION public._is_recruiter_fully_verified_internal(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_has_recruiter_role BOOLEAN := FALSE;
    v_rp_status TEXT;
    v_has_l1 BOOLEAN := FALSE;
    v_has_l2 BOOLEAN := FALSE;
    v_has_l3 BOOLEAN := FALSE;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = p_user_id
          AND ur.role = 'RECRUITER'
    ) INTO v_has_recruiter_role;

    IF NOT v_has_recruiter_role THEN
        RETURN FALSE;
    END IF;

    SELECT rp.verification_status
    INTO v_rp_status
    FROM public.recruiter_profiles rp
    WHERE rp.user_id = p_user_id;

    IF v_rp_status IS DISTINCT FROM 'VERIFIED' THEN
        RETURN FALSE;
    END IF;

    -- Latest combined application is authoritative; do not revive older approval
    -- after rejection, expiration, or a new pending application.
    RETURN COALESCE((
      SELECT vr.verification_status = 'VERIFIED'
        AND vr.submission_payload->>'evidenceUploadComplete' = 'true'
        AND (vr.expires_at IS NULL OR vr.expires_at > NOW())
        AND vr.submission_payload->>'recruiterType' = rp.recruiter_type
        AND vr.submission_payload->>'countryCode' = trim(rp.country_code)
      FROM public.verification_records vr
      JOIN public.recruiter_profiles rp ON rp.user_id = vr.user_id
      WHERE vr.user_id = p_user_id AND vr.verification_type = 'COMBINED_RECRUITER_VERIFICATION'
      ORDER BY vr.created_at DESC NULLS LAST, vr.id DESC LIMIT 1
    ), FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public._is_recruiter_fully_verified_internal(UUID) FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION public._is_recruiter_fully_verified_internal(UUID) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.is_recruiter_fully_verified(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT := auth.role();
    v_uid UUID := auth.uid();
BEGIN
    IF p_user_id IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Restrict probing: caller must be the recruiter themselves, an ADMIN, or service_role
    IF NOT (
        (v_jwt_role = 'service_role' AND v_uid IS NULL)
        OR (
            v_uid IS NOT NULL
            AND (
                v_uid = p_user_id
                OR EXISTS (
                    SELECT 1
                    FROM public.user_roles ur
                    WHERE ur.user_id = v_uid
                      AND ur.role = 'ADMIN'
                )
            )
        )
    ) THEN
        RAISE EXCEPTION 'Unauthorized verification status probe.'
            USING ERRCODE = '42501';
    END IF;

    RETURN public._is_recruiter_fully_verified_internal(p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.is_recruiter_fully_verified(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_recruiter_fully_verified(UUID) TO authenticated, service_role;
ALTER FUNCTION public.is_recruiter_fully_verified(UUID) OWNER TO postgres;

-- Enforce verification gating directly on public.jobs (prevents REST API bypasses)
CREATE OR REPLACE FUNCTION public.enforce_recruiter_verification_on_jobs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT := auth.role();
    v_uid UUID := auth.uid();
    v_is_verified BOOLEAN := FALSE;
BEGIN
    v_is_verified := public._is_recruiter_fully_verified_internal(NEW.recruiter_id);

    IF TG_OP = 'INSERT' THEN
        IF v_jwt_role = 'authenticated'
           AND (v_uid IS NULL OR NEW.recruiter_id IS DISTINCT FROM v_uid) THEN
            RAISE EXCEPTION 'Recruiters can only create jobs for their own account.'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.status = 'PUBLISHED' AND NOT v_is_verified THEN
            RAISE EXCEPTION
                'Combined recruiter verification must be approved before publishing jobs.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.recruiter_id IS DISTINCT FROM OLD.recruiter_id
           AND NOT (v_jwt_role = 'service_role' AND v_uid IS NULL) THEN
            RAISE EXCEPTION 'Job ownership (recruiter_id) cannot be reassigned.'
                USING ERRCODE = '42501';
        END IF;

        -- Preserve Migration 006 atomic vacancy release (`cancel_unjoined_employment`):
        -- `protect_job_vacancy_count` (006, runs alphabetically before this trigger)
        -- ensures only trusted `postgres` RPCs can decrement `filled_vacancies`.
        -- If verification expired since the job filled, transition to PAUSED instead
        -- of re-publishing an unverified job or blocking worker offer cancellation.
        IF OLD.status = 'FILLED'
           AND NEW.status = 'PUBLISHED'
           AND COALESCE(NEW.filled_vacancies, 0) < COALESCE(OLD.filled_vacancies, 0) THEN
            IF NOT v_is_verified THEN
                NEW.status := 'PAUSED';
            END IF;
            RETURN NEW;
        END IF;

        IF NEW.status = 'PUBLISHED'
           AND (OLD.status IS DISTINCT FROM 'PUBLISHED') THEN
            IF COALESCE(NEW.filled_vacancies, 0) >= COALESCE(NEW.vacancies, 1) THEN
                RAISE EXCEPTION 'Cannot publish a job whose vacancies are already completely filled.'
                    USING ERRCODE = '42501';
            END IF;

            IF NOT v_is_verified THEN
                RAISE EXCEPTION
                    'Recruiter verification must be complete and unexpired before publishing jobs.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        IF NEW.status = 'PUBLISHED'
           AND v_jwt_role = 'authenticated'
           AND v_uid IS NOT NULL
           AND v_uid = NEW.recruiter_id
           AND NOT v_is_verified THEN
            RAISE EXCEPTION
                'Recruiter verification must remain active to publish or keep editing live openings.'
                USING ERRCODE = '42501';
        END IF;

        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_recruiter_verification_on_jobs() OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_enforce_recruiter_verification_on_jobs ON public.jobs;

CREATE TRIGGER trg_enforce_recruiter_verification_on_jobs
BEFORE INSERT OR UPDATE
ON public.jobs
FOR EACH ROW
EXECUTE FUNCTION public.enforce_recruiter_verification_on_jobs();

-- Tighten RLS policies on public.jobs to match trigger enforcement cleanly
DROP POLICY IF EXISTS "Recruiters can create their own jobs" ON public.jobs;

CREATE POLICY "Recruiters can create their own jobs"
ON public.jobs FOR INSERT
TO authenticated
WITH CHECK (
    recruiter_id = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.recruiter_profiles rp
        WHERE rp.user_id = (SELECT auth.uid())
    )
    AND (status = 'DRAFT' OR public.is_recruiter_fully_verified((SELECT auth.uid())))
);

DROP POLICY IF EXISTS "Recruiters can update their own jobs" ON public.jobs;

CREATE POLICY "Recruiters can update their own jobs"
ON public.jobs FOR UPDATE
TO authenticated
USING (recruiter_id = (SELECT auth.uid()))
WITH CHECK (
    recruiter_id = (SELECT auth.uid())
    AND (
        status <> 'PUBLISHED'
        OR public.is_recruiter_fully_verified((SELECT auth.uid()))
    )
);

-- Tighten child job tables so unverified/expired recruiters cannot mutate live PUBLISHED jobs via REST
DROP POLICY IF EXISTS "Recruiters can add skills to own jobs" ON public.job_skills;

CREATE POLICY "Recruiters can add skills to own jobs"
ON public.job_skills FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_skills.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
);

DROP POLICY IF EXISTS "Recruiters can remove skills from own jobs" ON public.job_skills;

CREATE POLICY "Recruiters can remove skills from own jobs"
ON public.job_skills FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_skills.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
);

DROP POLICY IF EXISTS "Recruiters manage schedules of own jobs" ON public.job_schedules;

CREATE POLICY "Recruiters manage schedules of own jobs"
ON public.job_schedules FOR ALL
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_schedules.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_schedules.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
);

DROP POLICY IF EXISTS "Recruiters can add translations to own jobs" ON public.job_translations;

CREATE POLICY "Recruiters can add translations to own jobs"
ON public.job_translations FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_translations.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
);

DROP POLICY IF EXISTS "Recruiters can update translations of own jobs" ON public.job_translations;

CREATE POLICY "Recruiters can update translations of own jobs"
ON public.job_translations FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_translations.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_translations.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
);

DROP POLICY IF EXISTS "Recruiters can delete translations of own jobs" ON public.job_translations;

CREATE POLICY "Recruiters can delete translations of own jobs"
ON public.job_translations FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_translations.job_id
          AND j.recruiter_id = (SELECT auth.uid())
          AND (
              j.status <> 'PUBLISHED'
              OR public.is_recruiter_fully_verified((SELECT auth.uid()))
          )
    )
);

-- Fail safely on duplicate existing pending combined rows; inspect before applying.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_pending_combined_recruiter
 ON public.verification_records(user_id)
 WHERE verification_type = 'COMBINED_RECRUITER_VERIFICATION' AND verification_status = 'PENDING';


-- End 023_combined_recruiter_verification.sql

-- Begin 024_category_publish_guard.sql
-- Proposed category guard, generated from application rules; test in staging before applying.

CREATE OR REPLACE FUNCTION public.enforce_category_verification_on_jobs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_needle text; v_bucket text; v_country text; v_remote boolean; v_expiry boolean; v_ok boolean;
BEGIN
 IF NEW.status IS DISTINCT FROM 'PUBLISHED' THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' THEN
  IF OLD.status = 'PUBLISHED'
   AND NEW.category_id IS NOT DISTINCT FROM OLD.category_id
   AND NEW.custom_category IS NOT DISTINCT FROM OLD.custom_category
   AND NEW.country_code IS NOT DISTINCT FROM OLD.country_code
   AND NEW.work_mode IS NOT DISTINCT FROM OLD.work_mode
   AND NEW.recruiter_id IS NOT DISTINCT FROM OLD.recruiter_id
   AND auth.uid() IS DISTINCT FROM NEW.recruiter_id THEN RETURN NEW; END IF;
 END IF;
 SELECT lower(trim(COALESCE(c.name,'') || ' ' || COALESCE(NEW.custom_category,''))) INTO v_needle
 FROM (SELECT 1) seed LEFT JOIN public.job_categories c ON c.id=NEW.category_id;
 v_bucket := CASE
  WHEN strpos(v_needle, 'domestic') > 0 OR strpos(v_needle, 'household') > 0 OR strpos(v_needle, 'babysit') > 0 OR strpos(v_needle, 'elderly care') > 0 OR strpos(v_needle, 'housekeeping') > 0 OR strpos(v_needle, 'maid') > 0 THEN 'DOMESTIC'
  WHEN strpos(v_needle, 'agriculture') > 0 OR strpos(v_needle, 'farming') > 0 OR strpos(v_needle, 'forestry') > 0 OR strpos(v_needle, 'crop') > 0 OR strpos(v_needle, 'livestock') > 0 OR strpos(v_needle, 'dairy') > 0 OR strpos(v_needle, 'horticulture') > 0 THEN 'AGRICULTURE'
  WHEN strpos(v_needle, 'driving') > 0 OR strpos(v_needle, 'transport') > 0 OR strpos(v_needle, 'chauffeur') > 0 OR strpos(v_needle, 'fleet') > 0 OR strpos(v_needle, 'truck') > 0 OR v_needle ~ '(^|[^a-z0-9])bus([^a-z0-9]|$)' THEN 'DRIVING'
  WHEN strpos(v_needle, 'delivery') > 0 OR strpos(v_needle, 'courier') > 0 OR strpos(v_needle, 'logistics') > 0 OR strpos(v_needle, 'warehouse') > 0 OR strpos(v_needle, 'dispatch') > 0 THEN 'DELIVERY'
  WHEN strpos(v_needle, 'retail') > 0 OR strpos(v_needle, 'sales') > 0 OR strpos(v_needle, 'customer service') > 0 OR strpos(v_needle, 'store') > 0 OR strpos(v_needle, 'shop') > 0 OR strpos(v_needle, 'cashier') > 0 THEN 'RETAIL'
  WHEN strpos(v_needle, 'hospitality') > 0 OR strpos(v_needle, 'food') > 0 OR strpos(v_needle, 'beverage') > 0 OR strpos(v_needle, 'hotel') > 0 OR strpos(v_needle, 'restaurant') > 0 OR strpos(v_needle, 'catering') > 0 OR strpos(v_needle, 'kitchen') > 0 THEN 'HOSPITALITY'
  WHEN strpos(v_needle, 'healthcare') > 0 OR strpos(v_needle, 'caregiving') > 0 OR strpos(v_needle, 'nursing') > 0 OR strpos(v_needle, 'medical') > 0 OR strpos(v_needle, 'clinic') > 0 OR strpos(v_needle, 'pharmacy') > 0 OR strpos(v_needle, 'patient') > 0 THEN 'HEALTHCARE'
  WHEN strpos(v_needle, 'construction') > 0 OR strpos(v_needle, 'civil') > 0 OR strpos(v_needle, 'masonry') > 0 OR strpos(v_needle, 'carpentry') > 0 OR strpos(v_needle, 'scaffolding') > 0 THEN 'CONSTRUCTION'
  WHEN strpos(v_needle, 'skilled trades') > 0 OR strpos(v_needle, 'maintenance') > 0 OR strpos(v_needle, 'electrical') > 0 OR strpos(v_needle, 'plumbing') > 0 OR strpos(v_needle, 'welding') > 0 OR strpos(v_needle, 'hvac') > 0 OR strpos(v_needle, 'mechanic') > 0 THEN 'SKILLED_TRADES'
  WHEN strpos(v_needle, 'security') > 0 OR strpos(v_needle, 'facility management') > 0 OR strpos(v_needle, 'patrol') > 0 OR strpos(v_needle, 'guard') > 0 THEN 'SECURITY'
  WHEN strpos(v_needle, 'education') > 0 OR strpos(v_needle, 'training') > 0 OR strpos(v_needle, 'tutoring') > 0 OR strpos(v_needle, 'school') > 0 OR strpos(v_needle, 'coaching') > 0 THEN 'EDUCATION'
  WHEN strpos(v_needle, 'manufacturing') > 0 OR strpos(v_needle, 'factory') > 0 OR strpos(v_needle, 'production') > 0 OR strpos(v_needle, 'garment') > 0 OR strpos(v_needle, 'assembly') > 0 THEN 'MANUFACTURING'
  WHEN strpos(v_needle, 'energy') > 0 OR strpos(v_needle, 'utilities') > 0 OR strpos(v_needle, 'environment') > 0 OR strpos(v_needle, 'solar') > 0 OR strpos(v_needle, 'water') > 0 THEN 'ENERGY'
  WHEN strpos(v_needle, 'cleaning') > 0 OR strpos(v_needle, 'sanitation') > 0 OR strpos(v_needle, 'janitorial') > 0 OR strpos(v_needle, 'waste') > 0 THEN 'CLEANING'
  WHEN strpos(v_needle, 'beauty') > 0 OR strpos(v_needle, 'wellness') > 0 OR strpos(v_needle, 'salon') > 0 OR v_needle ~ '(^|[^a-z0-9])spa([^a-z0-9]|$)' OR strpos(v_needle, 'fitness') > 0 THEN 'BEAUTY'
  WHEN strpos(v_needle, 'animal care') > 0 OR strpos(v_needle, 'veterinary') > 0 OR strpos(v_needle, 'kennel') > 0 OR v_needle ~ '(^|[^a-z0-9])pet([^a-z0-9]|$)' THEN 'ANIMAL_CARE'
  WHEN strpos(v_needle, 'information technology') > 0 OR strpos(v_needle, 'software') > 0 OR strpos(v_needle, 'engineering') > 0 OR strpos(v_needle, 'administration') > 0 OR strpos(v_needle, 'office') > 0 OR strpos(v_needle, 'clerical') > 0 OR strpos(v_needle, 'finance') > 0 OR strpos(v_needle, 'accounting') > 0 OR strpos(v_needle, 'legal') > 0 OR strpos(v_needle, 'media') > 0 OR strpos(v_needle, 'design') > 0 OR strpos(v_needle, 'creative') > 0 OR strpos(v_needle, 'technology') > 0 OR strpos(v_needle, 'business') > 0 THEN 'CORPORATE_DIGITAL'
  WHEN strpos(v_needle, 'general labor') > 0 OR strpos(v_needle, 'seasonal') > 0 OR strpos(v_needle, 'loading') > 0 OR strpos(v_needle, 'moving') > 0 OR strpos(v_needle, 'event') > 0 THEN 'GENERAL_LABOR'
 ELSE 'GENERAL' END;
 v_remote := v_bucket IN ('AGRICULTURE','DRIVING','DELIVERY','RETAIL','HOSPITALITY','CONSTRUCTION','SKILLED_TRADES','SECURITY','EDUCATION','MANUFACTURING','ENERGY','CLEANING','BEAUTY','ANIMAL_CARE','GENERAL_LABOR','GENERAL');
 v_expiry := v_bucket IN ('DRIVING','HOSPITALITY','HEALTHCARE','CONSTRUCTION','SECURITY','MANUFACTURING','ENERGY');
 IF NEW.work_mode = 'REMOTE' AND (v_remote OR (v_bucket='CORPORATE_DIGITAL' AND EXISTS (
 SELECT 1 FROM public.recruiter_profiles WHERE user_id=NEW.recruiter_id AND recruiter_type IN ('BUSINESS','ORGANIZATION')
 ))) THEN RETURN NEW; END IF;
 SELECT upper(COALESCE(NULLIF(trim(NEW.country_code),''), NULLIF(trim(country_code),''), 'DEFAULT'))
 INTO v_country FROM public.recruiter_profiles WHERE user_id=NEW.recruiter_id;
 SELECT COALESCE((SELECT vr.verification_status='VERIFIED' AND vr.document_path IS NOT NULL
  AND (NOT v_expiry OR vr.expires_at IS NOT NULL) AND (vr.expires_at IS NULL OR vr.expires_at > now())
  FROM public.verification_records vr WHERE vr.user_id=NEW.recruiter_id
  AND vr.verification_type='JOB_CATEGORY_EVIDENCE'
  AND vr.submission_payload->>'categoryBucket'=v_bucket
  AND upper(vr.submission_payload->>'countryCode')=v_country
  ORDER BY vr.created_at DESC NULLS LAST, vr.id DESC LIMIT 1),false) INTO v_ok;
 IF NOT v_ok THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.status='FILLED' AND NEW.filled_vacancies < OLD.filled_vacancies THEN
    NEW.status := 'PAUSED'; RETURN NEW;
   END IF;
  END IF;
  RAISE EXCEPTION 'Category and country verification required before publishing' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_category_verification_on_jobs() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_require_category_verification ON public.jobs;
CREATE TRIGGER trg_require_category_verification BEFORE INSERT OR UPDATE ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.enforce_category_verification_on_jobs();


-- End 024_category_publish_guard.sql

-- Begin 025_email_notification_outbox.sql
-- Proposed migration: opt-in instant email only. Apply to staging after 019–024.

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS email_opt_in boolean NOT NULL DEFAULT false;
-- Existing email_enabled defaulted true, so do NOT infer consent from it.
ALTER TABLE public.notification_preferences ALTER COLUMN email_enabled SET DEFAULT false;
CREATE TABLE IF NOT EXISTS public.notification_email_outbox (
  notification_id uuid PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSING','ACCEPTED','SKIPPED','FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  result_code text,
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_email_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_email_outbox TO service_role;
CREATE INDEX IF NOT EXISTS notification_email_outbox_work_idx
  ON public.notification_email_outbox(status,next_attempt_at,lease_until);

CREATE OR REPLACE FUNCTION public.queue_notification_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.notification_preferences p
    WHERE p.user_id=NEW.user_id AND p.email_opt_in IS TRUE
      AND p.email_enabled IS TRUE AND p.frequency='INSTANT') THEN
    INSERT INTO public.notification_email_outbox(notification_id)
      VALUES (NEW.id) ON CONFLICT (notification_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_notification_email() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_queue_notification_email ON public.notifications;
CREATE TRIGGER trg_queue_notification_email AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.queue_notification_email();

-- Worker claims are atomic; stale leases can be reclaimed. No user-facing RPC.
CREATE OR REPLACE FUNCTION public.claim_notification_emails(p_limit integer DEFAULT 5)
RETURNS SETOF public.notification_email_outbox
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.notification_email_outbox SET status='FAILED',result_code='RETRY_WINDOW_EXPIRED',
    lease_token=NULL,lease_until=NULL,updated_at=now()
  WHERE (status='PENDING' OR (status='PROCESSING' AND lease_until<=now()))
    AND (attempts>=5 OR created_at<=now()-interval '20 hours');
  RETURN QUERY
  WITH candidate AS (
    SELECT o.notification_id FROM public.notification_email_outbox o
      WHERE (o.status='PENDING' OR (o.status='PROCESSING' AND o.lease_until<=now()))
        AND o.next_attempt_at<=now() AND o.attempts<5
        AND o.created_at>now()-interval '20 hours'
      ORDER BY o.next_attempt_at,o.created_at,o.notification_id
      FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(coalesce(p_limit,5),10))
  )
  UPDATE public.notification_email_outbox o
    SET status='PROCESSING',attempts=o.attempts+1,lease_token=gen_random_uuid(),
      lease_until=now()+interval '10 minutes',updated_at=now()
    FROM candidate c WHERE o.notification_id=c.notification_id RETURNING o.*;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_emails(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_emails(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_notification_email(
 p_notification_id uuid,p_lease_token uuid,p_status text,p_result_code text,
 p_provider_message_id text DEFAULT NULL,p_delay_seconds integer DEFAULT 60)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  IF p_status NOT IN ('ACCEPTED','SKIPPED','FAILED','PENDING') THEN
    RAISE EXCEPTION 'Invalid email outcome';
  END IF;
  UPDATE public.notification_email_outbox SET
    status=CASE WHEN p_status='PENDING' AND attempts>=5 THEN 'FAILED' ELSE p_status END,
    result_code=left(p_result_code,64),provider_message_id=left(p_provider_message_id,128),
    next_attempt_at=now()+make_interval(secs=>greatest(30,least(coalesce(p_delay_seconds,60),3600))),
    lease_token=NULL,lease_until=NULL,updated_at=now()
  WHERE notification_id=p_notification_id AND status='PROCESSING'
    AND lease_token=p_lease_token AND lease_until>now();
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN v_count=1;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_notification_email(uuid,uuid,text,text,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_notification_email(uuid,uuid,text,text,text,integer) TO service_role;


-- End 025_email_notification_outbox.sql

-- Begin 026_application_resume_rls_recursion_fix.sql
-- Fix recursive application INSERT -> resumes SELECT -> applications RLS.
-- Keep resume ownership checks based exclusively on current authenticated identity.

CREATE OR REPLACE FUNCTION public.owns_application_resume(p_resume_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.resumes r WHERE r.id=p_resume_id AND r.worker_id=auth.uid()
 );
$$;
ALTER FUNCTION public.owns_application_resume(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.owns_application_resume(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owns_application_resume(uuid) TO authenticated;
DROP POLICY IF EXISTS "Workers can apply to published jobs" ON public.applications;
CREATE POLICY "Workers can apply to published jobs"
ON public.applications FOR INSERT TO authenticated
WITH CHECK (
 worker_id=(SELECT auth.uid()) AND status='APPLIED' AND recruiter_notes IS NULL
 AND EXISTS (
   SELECT 1 FROM public.jobs j WHERE j.id=applications.job_id
   AND j.status='PUBLISHED' AND j.filled_vacancies<j.vacancies
   AND j.recruiter_id<>(SELECT auth.uid())
   AND (j.expires_at IS NULL OR j.expires_at>now())
   AND NOT public.is_users_blocked((SELECT auth.uid()),j.recruiter_id)
   AND (j.resume_requirement<>'MANDATORY' OR applications.resume_id IS NOT NULL)
 )
 AND (resume_id IS NULL OR public.owns_application_resume(resume_id))
);


-- End 026_application_resume_rls_recursion_fix.sql

-- Begin 027_atomic_account_workflows.sql
-- Forward migration: self-scoped transactional account operations.
-- Invoker security retains existing RLS/triggers. No service key in the browser.


CREATE OR REPLACE FUNCTION public.activate_my_workspace(p_role text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('JOB_SEEKER','RECRUITER') THEN
    RAISE EXCEPTION 'Invalid workspace role' USING ERRCODE = '22023';
  END IF;
  -- Same lock order as onboarding; serializes duplicate requests for this account.
  PERFORM 1 FROM public.profiles WHERE id=v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account profile is missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES(v_uid,p_role)
    ON CONFLICT(user_id,role) DO NOTHING;
  IF p_role='JOB_SEEKER' THEN
    INSERT INTO public.worker_profiles(user_id) VALUES(v_uid) ON CONFLICT(user_id) DO NOTHING;
  ELSE
    INSERT INTO public.recruiter_profiles(user_id,recruiter_type) VALUES(v_uid,'INDIVIDUAL')
      ON CONFLICT(user_id) DO NOTHING;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.activate_my_workspace(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.activate_my_workspace(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_my_onboarding(p_data jsonb)
RETURNS timestamptz LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_worker boolean;
  v_recruiter boolean;
  v_experience numeric;
  v_country text;
  v_language text;
  v_availability text;
  v_types text[];
  v_categories uuid[];
  v_skills uuid[];
  v_interests uuid[];
  v_availability_id uuid;
  v_search_id uuid;
  v_recruiter_country text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_data IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
    OR octet_length(p_data::text)>65536 OR p_data ? 'userId' OR p_data ? 'user_id' THEN
    RAISE EXCEPTION 'Invalid onboarding payload' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id=v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account profile is missing' USING ERRCODE='P0002'; END IF;
  v_worker := coalesce((p_data->>'enableWorker')::boolean,false);
  v_recruiter := coalesce((p_data->>'enableRecruiter')::boolean,false);
  IF NOT (v_worker OR v_recruiter) THEN
    RAISE EXCEPTION 'Choose at least one workspace' USING ERRCODE='22023';
  END IF;
  IF jsonb_typeof(p_data->'selectedSkills') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'selectedInterestIds') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_data->'selectedSkills') NOT BETWEEN 1 AND 100
    OR jsonb_array_length(p_data->'selectedInterestIds') NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Choose at least one skill and one interest (maximum 100 each)' USING ERRCODE='22023';
  END IF;
  SELECT array_agg(s.skill_id) INTO v_skills FROM jsonb_to_recordset(p_data->'selectedSkills') AS s(skill_id uuid,skill_level text);
  SELECT array_agg(x::uuid) INTO v_interests FROM jsonb_array_elements_text(p_data->'selectedInterestIds') AS x;
  IF cardinality(v_skills) IS DISTINCT FROM (SELECT count(DISTINCT x)::int FROM unnest(v_skills) x)
    OR cardinality(v_interests) IS DISTINCT FROM (SELECT count(DISTINCT x)::int FROM unnest(v_interests) x)
    OR NOT (SELECT count(*)=cardinality(v_skills) FROM public.skills WHERE id=ANY(v_skills))
    OR NOT (SELECT count(*)=cardinality(v_interests) FROM public.interests WHERE id=ANY(v_interests))
    OR EXISTS(SELECT 1 FROM jsonb_to_recordset(p_data->'selectedSkills') AS s(skill_id uuid,skill_level text)
              WHERE coalesce(s.skill_level,'INTERMEDIATE') NOT IN ('BEGINNER','INTERMEDIATE','ADVANCED','EXPERT')) THEN
    RAISE EXCEPTION 'Invalid or duplicate catalogue selections' USING ERRCODE='22023';
  END IF;
  IF length(btrim(coalesce(p_data->>'fullName',''))) NOT BETWEEN 1 AND 200
    OR length(coalesce(p_data->>'phone',''))>40
    OR length(coalesce(p_data->>'workerBio',''))>5000
    OR length(coalesce(p_data->>'preferredCity',''))>150
    OR length(coalesce(p_data->>'preferredHours',''))>150 THEN
    RAISE EXCEPTION 'Invalid profile text fields' USING ERRCODE='22023';
  END IF;
  v_country := nullif(btrim(p_data->>'preferredCountry'),'');
  v_language := coalesce(nullif(btrim(p_data->>'preferredLanguage'),''),'en');
  v_experience := coalesce((p_data->>'experienceYears')::numeric,0);
  IF v_experience<0 OR v_experience>99 OR NOT EXISTS(SELECT 1 FROM public.languages WHERE language_tag=v_language AND is_active)
    OR v_country IS NULL OR NOT EXISTS(SELECT 1 FROM public.countries WHERE country_code=v_country AND is_active) THEN
    RAISE EXCEPTION 'Invalid experience, language or country' USING ERRCODE='22023';
  END IF;
  IF v_worker THEN
    IF jsonb_typeof(p_data->'preferredJobTypes') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_data->'preferredJobTypes') NOT BETWEEN 1 AND 15
       OR jsonb_typeof(p_data->'selectedCategoryIds') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_data->'selectedCategoryIds')>100 THEN
      RAISE EXCEPTION 'Invalid worker preferences' USING ERRCODE='22023';
    END IF;
    SELECT array_agg(DISTINCT x) INTO v_types FROM jsonb_array_elements_text(p_data->'preferredJobTypes') AS x;
    IF EXISTS(SELECT 1 FROM unnest(v_types) x WHERE x IS NULL OR x NOT IN
      ('FULL_TIME','PART_TIME','DAILY_WAGE','TEMPORARY','SEASONAL','CONTRACT','FREELANCE','INTERNSHIP','RECURRING')) THEN
      RAISE EXCEPTION 'Invalid employment type' USING ERRCODE='22023';
    END IF;
    SELECT coalesce(array_agg(DISTINCT x::uuid),ARRAY[]::uuid[]) INTO v_categories
      FROM jsonb_array_elements_text(p_data->'selectedCategoryIds') AS x;
    IF NOT (SELECT count(*)=cardinality(v_categories) FROM public.job_categories WHERE id=ANY(v_categories) AND is_active) THEN
      RAISE EXCEPTION 'Invalid category selection' USING ERRCODE='22023';
    END IF;
    v_availability := coalesce(nullif(p_data->>'availabilityStatus',''),'AVAILABLE');
    IF v_availability NOT IN ('AVAILABLE','AVAILABLE_FROM_DATE','WEEKENDS_ONLY','PART_TIME_ONLY','TEMPORARILY_UNAVAILABLE','EMPLOYED') THEN
      RAISE EXCEPTION 'Invalid availability' USING ERRCODE='22023';
    END IF;
  END IF;

  INSERT INTO public.user_skills(user_id,skill_id,skill_level,years_experience)
    SELECT v_uid,s.skill_id,coalesce(s.skill_level,'INTERMEDIATE'),v_experience
    FROM jsonb_to_recordset(p_data->'selectedSkills') AS s(skill_id uuid,skill_level text)
    ON CONFLICT(user_id,skill_id) DO UPDATE SET skill_level=excluded.skill_level,years_experience=excluded.years_experience;
  INSERT INTO public.user_interests(user_id,interest_id)
    SELECT v_uid,x FROM unnest(v_interests) x ON CONFLICT(user_id,interest_id) DO NOTHING;
  -- Compare with actual current database state, never with stale browser row IDs.
  DELETE FROM public.user_skills WHERE user_id=v_uid AND NOT(skill_id=ANY(v_skills));
  DELETE FROM public.user_interests WHERE user_id=v_uid AND NOT(interest_id=ANY(v_interests));

  IF v_worker THEN
    PERFORM public.activate_my_workspace('JOB_SEEKER');
    UPDATE public.worker_profiles SET bio=nullif(btrim(p_data->>'workerBio'),''),
      experience_years=v_experience, preferred_country=v_country,
      preferred_city=nullif(btrim(p_data->>'preferredCity'),''),preferred_job_types=v_types,
      willing_to_relocate=coalesce((p_data->>'willingToRelocate')::boolean,false),
      availability_status=v_availability,updated_at=v_now WHERE user_id=v_uid;
    SELECT id INTO v_availability_id FROM public.worker_availability WHERE worker_id=v_uid
      ORDER BY updated_at DESC NULLS LAST,id DESC LIMIT 1 FOR UPDATE;
    IF v_availability_id IS NULL THEN
      INSERT INTO public.worker_availability(worker_id,availability_status,available_from,preferred_hours,updated_at)
        VALUES(v_uid,v_availability,CASE WHEN v_availability='AVAILABLE_FROM_DATE' THEN nullif(p_data->>'availableFrom','')::date END,
        nullif(btrim(p_data->>'preferredHours'),''),v_now);
    ELSE
      UPDATE public.worker_availability SET availability_status=v_availability,
        available_from=CASE WHEN v_availability='AVAILABLE_FROM_DATE' THEN nullif(p_data->>'availableFrom','')::date END,
        preferred_hours=nullif(btrim(p_data->>'preferredHours'),''),updated_at=v_now
        WHERE id=v_availability_id AND worker_id=v_uid;
    END IF;
    SELECT id INTO v_search_id FROM public.saved_searches WHERE user_id=v_uid AND search_name='Onboarding Category Preferences'
      ORDER BY updated_at DESC,id DESC LIMIT 1 FOR UPDATE;
    IF v_search_id IS NOT NULL THEN
      UPDATE public.saved_searches SET query_filters=jsonb_build_object('category_ids',v_categories),updated_at=v_now
        WHERE id=v_search_id AND user_id=v_uid;
    ELSIF cardinality(v_categories)>0 THEN
      INSERT INTO public.saved_searches(user_id,search_name,query_filters,alert_enabled)
        VALUES(v_uid,'Onboarding Category Preferences',jsonb_build_object('category_ids',v_categories),false);
    END IF;
  END IF;
  IF v_recruiter THEN
    -- Onboarding is not the recruiter verification/profile editing path.
    -- Existing recruiter type and verified profile context remain unchanged.
    v_recruiter_country := coalesce(nullif(btrim(p_data->>'recruiterCountry'),''),v_country);
    IF NOT EXISTS(SELECT 1 FROM public.countries WHERE country_code=v_recruiter_country AND is_active)
       OR coalesce(p_data->>'recruiterType','INDIVIDUAL') NOT IN ('INDIVIDUAL','BUSINESS','ORGANIZATION')
       OR length(coalesce(p_data->>'businessName',''))>200 OR length(coalesce(p_data->>'recruiterDescription',''))>5000
       OR length(coalesce(p_data->>'recruiterCity',''))>150 OR length(coalesce(p_data->>'recruiterWebsite',''))>500 THEN
      RAISE EXCEPTION 'Invalid recruiter profile data' USING ERRCODE='22023';
    END IF;
    INSERT INTO public.user_roles(user_id,role) VALUES(v_uid,'RECRUITER') ON CONFLICT(user_id,role) DO NOTHING;
    INSERT INTO public.recruiter_profiles(user_id,recruiter_type,business_name,description,country_code,city,website)
      VALUES(v_uid,coalesce(p_data->>'recruiterType','INDIVIDUAL'),nullif(btrim(p_data->>'businessName'),''),
      nullif(btrim(p_data->>'recruiterDescription'),''),v_recruiter_country,
      nullif(btrim(coalesce(p_data->>'recruiterCity',p_data->>'preferredCity')),''),nullif(btrim(p_data->>'recruiterWebsite'),''))
      ON CONFLICT(user_id) DO NOTHING;
  END IF;
  UPDATE public.profiles SET full_name=btrim(p_data->>'fullName'),phone=nullif(btrim(p_data->>'phone'),''),
    preferred_language=v_language,country_code=v_country,onboarding_completed_at=v_now,updated_at=v_now WHERE id=v_uid;
  RETURN v_now;
END;
$$;
REVOKE ALL ON FUNCTION public.save_my_onboarding(jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.save_my_onboarding(jsonb) TO authenticated;


-- End 027_atomic_account_workflows.sql

-- Begin 028_atomic_verification_decisions.sql
-- Forward migration: combined review state, audit and in-app notification in one DB transaction.


-- Browser/admin JWTs must not assign a profile verification status out of band.
CREATE OR REPLACE FUNCTION public.require_server_recruiter_status_write()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF TG_OP='INSERT' THEN
      IF coalesce(NEW.verification_status,'UNVERIFIED') <> 'UNVERIFIED' THEN
        RAISE EXCEPTION 'Verification status requires a server decision' USING ERRCODE='42501';
      END IF;
    ELSIF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
      RAISE EXCEPTION 'Verification status requires a server decision' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.require_server_recruiter_status_write() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_require_server_recruiter_status_write ON public.recruiter_profiles;
CREATE TRIGGER trg_require_server_recruiter_status_write BEFORE INSERT OR UPDATE ON public.recruiter_profiles
  FOR EACH ROW EXECUTE FUNCTION public.require_server_recruiter_status_write();

-- A pending/cancelled/approved combined application must update the aggregate profile
-- in the same transaction. Old verification types never override the combined state.
CREATE OR REPLACE FUNCTION public.sync_combined_recruiter_status()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  v_profile public.recruiter_profiles%ROWTYPE;
  v_latest public.verification_records%ROWTYPE;
  v_status text;
BEGIN
  IF NEW.verification_type <> 'COMBINED_RECRUITER_VERIFICATION' THEN RETURN NEW; END IF;
  SELECT * INTO v_profile FROM public.recruiter_profiles WHERE user_id=NEW.user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recruiter profile missing' USING ERRCODE='55000';
  END IF;
  SELECT * INTO v_latest FROM public.verification_records
    WHERE user_id=NEW.user_id AND verification_type='COMBINED_RECRUITER_VERIFICATION'
    ORDER BY created_at DESC NULLS LAST,id DESC LIMIT 1;
  v_status := v_latest.verification_status;
  IF v_status='VERIFIED' AND (
      v_latest.submission_payload->>'evidenceUploadComplete' IS DISTINCT FROM 'true'
      OR (v_latest.expires_at IS NOT NULL AND v_latest.expires_at<=now())
      OR v_latest.submission_payload->>'recruiterType' IS DISTINCT FROM v_profile.recruiter_type
      OR v_latest.submission_payload->>'countryCode' IS DISTINCT FROM btrim(v_profile.country_code)
    ) THEN v_status := 'EXPIRED'; END IF;
  UPDATE public.recruiter_profiles SET verification_status=v_status,updated_at=now()
    WHERE user_id=NEW.user_id AND verification_status IS DISTINCT FROM v_status;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_combined_recruiter_status() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_sync_combined_recruiter_status ON public.verification_records;
CREATE TRIGGER trg_sync_combined_recruiter_status
  AFTER INSERT OR UPDATE OF verification_status,submission_payload,expires_at ON public.verification_records
  FOR EACH ROW EXECUTE FUNCTION public.sync_combined_recruiter_status();

CREATE OR REPLACE FUNCTION public.admin_review_verification(
  p_actor_id uuid,p_record_id uuid,p_status text,p_notes text DEFAULT NULL,p_expires_at timestamptz DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  v_record public.verification_records%ROWTYPE;
  v_profile public.recruiter_profiles%ROWTYPE;
  v_latest_id uuid;
  v_old_status text;
  v_notes text := nullif(btrim(p_notes),'');
  v_now timestamptz := now();
  v_expiry timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Server service role required' USING ERRCODE='42501';
  END IF;
  -- A trusted server supplies the actual authenticated actor (never the body).
  -- A role lock prevents concurrent revocation during the decision.
  PERFORM 1 FROM public.user_roles WHERE user_id=p_actor_id AND role='ADMIN' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN role required' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('VERIFIED','REJECTED','CHANGES_REQUESTED','EXPIRED')
     OR length(coalesce(v_notes,''))>1000
     OR (p_status IN ('REJECTED','CHANGES_REQUESTED') AND v_notes IS NULL)
     OR (p_expires_at IS NOT NULL AND NOT isfinite(p_expires_at)) THEN
    RAISE EXCEPTION 'Invalid verification decision or notes' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_record FROM public.verification_records WHERE id=p_record_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification record not found' USING ERRCODE='P0002'; END IF;
  IF v_record.user_id=p_actor_id THEN RAISE EXCEPTION 'Self verification forbidden' USING ERRCODE='42501'; END IF;
  -- A lost HTTP acknowledgement can be retried, without duplicate audit or delivery.
  IF v_record.verification_status=p_status AND v_record.reviewer_id=p_actor_id
     AND v_record.admin_notes IS NOT DISTINCT FROM v_notes
     AND (p_expires_at IS NULL OR p_expires_at IS NOT DISTINCT FROM v_record.expires_at) THEN
    RETURN to_jsonb(v_record);
  END IF;
  v_old_status:=v_record.verification_status;
  IF NOT coalesce(((v_old_status='PENDING' AND p_status IN ('VERIFIED','REJECTED','CHANGES_REQUESTED'))
       OR (v_old_status='VERIFIED' AND p_status='EXPIRED')),false) THEN
    RAISE EXCEPTION 'Application has already been reviewed or transition is not allowed' USING ERRCODE='55000';
  END IF;
  IF v_record.verification_type IN ('INDIVIDUAL_RECRUITER','BUSINESS_REGISTRATION','ORGANIZATION_REGISTRATION',
        'RECRUITER_LEVEL_1_IDENTITY','RECRUITER_LEVEL_2_COMPANY','RECRUITER_LEVEL_3_PHYSICAL')
        AND p_status='VERIFIED' THEN
    RAISE EXCEPTION 'Legacy recruiter verification must be replaced by a combined application' USING ERRCODE='55000';
  END IF;
  IF v_record.verification_type='COMBINED_RECRUITER_VERIFICATION' THEN
    IF v_record.submission_payload->>'evidenceUploadComplete' IS DISTINCT FROM 'true'
        OR v_record.document_path IS NULL
        OR jsonb_array_length(coalesce(v_record.evidence_files,'[]'::jsonb))=0 THEN
      RAISE EXCEPTION 'Application evidence is incomplete' USING ERRCODE='55000';
    END IF;
    SELECT * INTO v_profile FROM public.recruiter_profiles WHERE user_id=v_record.user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Recruiter profile missing' USING ERRCODE='55000'; END IF;
    SELECT id INTO v_latest_id FROM public.verification_records
      WHERE user_id=v_record.user_id AND verification_type=v_record.verification_type
      ORDER BY created_at DESC NULLS LAST,id DESC LIMIT 1;
    IF v_latest_id IS DISTINCT FROM p_record_id THEN
      RAISE EXCEPTION 'Application has been superseded' USING ERRCODE='55000';
    END IF;
    IF p_status='VERIFIED' AND (
      v_record.submission_payload->>'recruiterType' IS DISTINCT FROM v_profile.recruiter_type
      OR v_record.submission_payload->>'countryCode' IS DISTINCT FROM btrim(v_profile.country_code)
    ) THEN RAISE EXCEPTION 'Recruiter profile changed after evidence submission' USING ERRCODE='55000'; END IF;
  END IF;
  IF p_status='VERIFIED' AND v_record.verification_type='JOB_CATEGORY_EVIDENCE' AND v_record.document_path IS NULL THEN
    RAISE EXCEPTION 'Attach category evidence before approval' USING ERRCODE='55000';
  END IF;

  v_expiry:=coalesce(p_expires_at,v_record.expires_at);
  IF p_status='VERIFIED' THEN
    IF v_record.verification_type='COMBINED_RECRUITER_VERIFICATION' THEN
      v_expiry:=coalesce(v_expiry,v_now+interval '365 days');
    END IF;
    IF v_expiry IS NOT NULL AND v_expiry<=v_now THEN
      RAISE EXCEPTION 'Approval expiry must be in the future' USING ERRCODE='22023';
    END IF;
  END IF;

  UPDATE public.verification_records SET verification_status=p_status,notes=v_notes,admin_notes=v_notes,
    reviewer_id=p_actor_id,verified_at=CASE WHEN p_status='VERIFIED' THEN v_now ELSE v_record.verified_at END,
    expires_at=v_expiry,reviewed_at=v_now,rejection_reason=CASE WHEN p_status='REJECTED' THEN v_notes END,
    reverification_due_at=v_expiry WHERE id=p_record_id RETURNING * INTO v_record;
  -- The combined profile is updated by the synchronous trigger. Both these inserts
  -- are part of the same transaction; a hard insert error rolls back the decision.
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor_id,'ADMIN_VERIFICATION_DECISION','verification_records',p_record_id,
      jsonb_build_object('target_user_id',v_record.user_id,'previous_status',v_old_status,'verification_status',p_status));
  INSERT INTO public.notifications(user_id,notification_type,title,message)
    VALUES(v_record.user_id,'VERIFICATION_UPDATE','Verification '||p_status,
      'Your verification status has changed. Open WORKSPHERE to view the decision and any instructions.');
  -- Existing preference trigger may suppress a notification intentionally.
  RETURN to_jsonb(v_record);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_review_verification(uuid,uuid,text,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_verification(uuid,uuid,text,text,timestamptz) TO service_role;


-- End 028_atomic_verification_decisions.sql

-- Begin 029_web_push_outbox.sql
-- Optional explicit per-device Web Push consent; default preference alone is not consent.

CREATE TABLE public.notification_push_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 endpoint text NOT NULL UNIQUE CHECK(octet_length(endpoint) BETWEEN 20 AND 2048),
 p256dh text NOT NULL CHECK(length(p256dh)=87),
 auth_key text NOT NULL CHECK(length(auth_key)=22),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_push_devices FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.notification_push_devices TO service_role;
CREATE INDEX notification_push_devices_user_idx ON public.notification_push_devices(user_id);

CREATE TABLE public.notification_push_outbox (
 notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES public.notification_push_devices(id) ON DELETE CASCADE,
 PRIMARY KEY(notification_id,device_id),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSING','ACCEPTED','SKIPPED','FAILED')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 lease_token uuid,
 lease_until timestamptz,
 result_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_push_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_push_outbox FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.notification_push_outbox TO service_role;
CREATE INDEX notification_push_outbox_work_idx ON public.notification_push_outbox(status,next_attempt_at,lease_until);
CREATE INDEX notification_push_outbox_device_idx ON public.notification_push_outbox(device_id);

-- Only the authenticated HTTP server registers a validated subscription. The
-- endpoint is globally unique and cannot be claimed by a different user.
CREATE FUNCTION public.register_notification_push_device(p_user_id uuid,p_endpoint text,p_p256dh text,p_auth_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Server required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile missing' USING ERRCODE='P0002'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.notification_preferences WHERE user_id=p_user_id AND push_enabled IS TRUE AND frequency='INSTANT')
 THEN RAISE EXCEPTION 'Save instant push preferences first' USING ERRCODE='55000'; END IF;
 SELECT id INTO v_id FROM public.notification_push_devices WHERE user_id=p_user_id AND endpoint=p_endpoint;
 IF v_id IS NULL AND (SELECT count(*) FROM public.notification_push_devices WHERE user_id=p_user_id)>=5
 THEN RAISE EXCEPTION 'Device limit reached' USING ERRCODE='55000'; END IF;
 INSERT INTO public.notification_push_devices(user_id,endpoint,p256dh,auth_key)
 VALUES(p_user_id,p_endpoint,p_p256dh,p_auth_key)
 ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now()
 WHERE notification_push_devices.user_id=excluded.user_id RETURNING id INTO v_id;
 IF v_id IS NULL THEN RAISE EXCEPTION 'Device is already registered to another account' USING ERRCODE='55000'; END IF;
 RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.register_notification_push_device(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_notification_push_device(uuid,text,text,text) TO service_role;

CREATE FUNCTION public.queue_notification_push()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- Individual registration is explicit consent; no backfill of historic notices.
 IF EXISTS(SELECT 1 FROM public.notification_preferences WHERE user_id=NEW.user_id AND push_enabled IS TRUE AND frequency='INSTANT') THEN
   INSERT INTO public.notification_push_outbox(notification_id,device_id)
     SELECT NEW.id,d.id FROM public.notification_push_devices d WHERE d.user_id=NEW.user_id
     ON CONFLICT(notification_id,device_id) DO NOTHING;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_notification_push() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_queue_notification_push AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.queue_notification_push();

CREATE FUNCTION public.claim_notification_push(p_limit integer DEFAULT 5)
RETURNS SETOF public.notification_push_outbox LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 UPDATE public.notification_push_outbox SET status='FAILED',result_code='RETRY_WINDOW_EXPIRED',
   lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE (status='PENDING' OR (status='PROCESSING' AND lease_until<=now()))
   AND (attempts>=5 OR created_at<=now()-interval '6 hours');
 RETURN QUERY WITH work AS (
   SELECT notification_id,device_id FROM public.notification_push_outbox
   WHERE (status='PENDING' OR (status='PROCESSING' AND lease_until<=now()))
   AND next_attempt_at<=now() AND attempts<5 AND created_at>now()-interval '6 hours'
   ORDER BY next_attempt_at,created_at,notification_id,device_id
   FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(coalesce(p_limit,5),10))
 )
 UPDATE public.notification_push_outbox o SET status='PROCESSING',attempts=o.attempts+1,
   lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',updated_at=now()
 FROM work WHERE o.notification_id=work.notification_id AND o.device_id=work.device_id RETURNING o.*;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_push(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_push(integer) TO service_role;

CREATE FUNCTION public.finish_notification_push(p_notification_id uuid,p_device_id uuid,p_lease_token uuid,
 p_status text,p_result_code text,p_delay_seconds integer DEFAULT 60)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_count integer;
BEGIN
 IF p_status IS NULL OR p_status NOT IN('PENDING','ACCEPTED','SKIPPED','FAILED') THEN
   RAISE EXCEPTION 'Invalid delivery status' USING ERRCODE='22023';
 END IF;
 UPDATE public.notification_push_outbox SET status=p_status,result_code=left(p_result_code,80),
   lease_token=NULL,lease_until=NULL,next_attempt_at=now()+make_interval(secs=>greatest(0,least(coalesce(p_delay_seconds,60),3600))),
   updated_at=now()
 WHERE notification_id=p_notification_id AND device_id=p_device_id AND status='PROCESSING'
 AND lease_token=p_lease_token AND lease_until>now();
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count=1;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_notification_push(uuid,uuid,uuid,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_notification_push(uuid,uuid,uuid,text,text,integer) TO service_role;
-- Turning global push off invalidates pending work immediately; re-enabling
-- cannot revive already-suppressed notifications. In-flight provider requests may finish.
CREATE FUNCTION public.cancel_push_on_preference_opt_out()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   UPDATE public.notification_push_outbox o SET status='SKIPPED',result_code='CONSENT_WITHDRAWN',
     lease_token=NULL,lease_until=NULL,updated_at=now()
     FROM public.notification_push_devices d WHERE d.id=o.device_id AND d.user_id=OLD.user_id
       AND o.status IN ('PENDING','PROCESSING');
   RETURN OLD;
 END IF;
 IF NEW.push_enabled IS NOT TRUE OR NEW.frequency IS DISTINCT FROM 'INSTANT' THEN
   UPDATE public.notification_push_outbox o SET status='SKIPPED',result_code='CONSENT_WITHDRAWN',
     lease_token=NULL,lease_until=NULL,updated_at=now()
     FROM public.notification_push_devices d WHERE d.id=o.device_id AND d.user_id=NEW.user_id
       AND o.status IN ('PENDING','PROCESSING');
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_push_on_preference_opt_out() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_cancel_push_on_preference_opt_out AFTER UPDATE OF push_enabled,frequency OR DELETE ON public.notification_preferences
 FOR EACH ROW EXECUTE FUNCTION public.cancel_push_on_preference_opt_out();


-- End 029_web_push_outbox.sql

-- Begin 06_post_reconciliation_hardening.sql
-- Additional grants and trigger-only hardening following reconciled 017–029.
-- Does not change user rows. Trigger invocation does not require caller EXECUTE.

ALTER FUNCTION public.guard_vacancy_count() SET search_path = '';
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_requests TO service_role;
DO $$
DECLARE r record;
BEGIN
 FOR r IN
   SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prokind='f'
     AND p.prorettype IN ('trigger'::regtype,'event_trigger'::regtype)
 LOOP
   EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',r.proname,r.args);
 END LOOP;
END $$;


-- End 06_post_reconciliation_hardening.sql

COMMIT;
