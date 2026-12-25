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

BEGIN;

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

COMMIT;
