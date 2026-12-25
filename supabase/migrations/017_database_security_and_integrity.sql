-- ============================================================================
-- WORKSPHERE
-- Migration 017: Database Security & Integrity Hardening (Stage 2, Step 1)
--
-- Migration status: LOCAL / UNEXECUTED until verified against live Supabase
-- migration history. Never modifies migrations 001–016.
--
-- Security & integrity fixes implemented without creating new public tables:
--   1. Recruiter self-verification protection (public.recruiter_profiles)
--      using verified request JWT role (`auth.role()`) and `auth.uid()` ONLY
--      (never `current_user` inside SECURITY DEFINER, never `user_metadata`).
--   2. Mutual user-block helper & RLS enforcement across conversations,
--      messages, applications, and interviews (while preserving read history).
--   3. Application insertion hardening (published/non-expired/vacancies open,
--      mandatory resume, resume ownership, non-self job, mutual block, safe
--      initial status = 'APPLIED' & recruiter_notes IS NULL).
--   4. Interview permission hardening (job-owning recruiter creation & updates).
--   5. Job/user safety report constraints & RLS integrity checks.
--   6. Audit log append-only immutability trigger, privilege hardening, and
--      ADMIN-only SELECT policy.
--
-- Integrity exclusions (preserved by design):
--   - No UNIQUE(worker_id) on worker_availability.
--   - No UNIQUE(job_id, day_of_week) or start_time < end_time on job_schedules.
--   - No duplicate account_status/is_suspended columns on public.profiles.
--
-- Idempotent & non-destructive: safe to rerun; preserves all valid records.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. PRIVILEGED / NON-SELF ADMIN HELPER & RECRUITER VERIFICATION PROTECTION
-- ============================================================================

-- Authorizes ONLY:
--   (a) A verified Supabase `service_role` JWT (where auth.role() = 'service_role'
--       and auth.uid() IS NULL, never from user_metadata/input claims), OR
--   (b) An authenticated user holding `ADMIN` in public.user_roles operating on
--       another user's record (auth.uid() <> p_target_user_id).
-- Does NOT check `current_user` inside SECURITY DEFINER (which resolves to owner).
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

-- Enforce that only trusted service_role requests or non-self ADMIN users may
-- assign or change `recruiter_profiles.verification_status`.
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

DROP TRIGGER IF EXISTS protect_recruiter_verification_status
ON public.recruiter_profiles;

CREATE TRIGGER protect_recruiter_verification_status
BEFORE INSERT OR UPDATE
ON public.recruiter_profiles
FOR EACH ROW
EXECUTE FUNCTION public.protect_recruiter_verification_status();

-- Constrain allowed verification_status values safely without breaking valid rows.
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

-- Allow authorized ADMIN users to view and moderate OTHER users' recruiter profiles
-- through RLS (`user_id <> auth.uid()` prevents admin self-moderation).
DROP POLICY IF EXISTS "Admins can view all recruiter profiles"
ON public.recruiter_profiles;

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

DROP POLICY IF EXISTS "Admins can moderate other recruiter profiles"
ON public.recruiter_profiles;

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


-- ============================================================================
-- 2. MUTUAL USER BLOCKING HELPER & POLICY ENFORCEMENT
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked_user
ON public.user_blocks(blocked_user_id, blocker_id);

-- Symmetric block check authorized strictly by verified JWT role & auth.uid().
-- Authenticated callers can inspect only pairs involving their own `auth.uid()`;
-- uninvolved callers receive SQLSTATE 42501 (insufficient_privilege).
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

-- Enforce mutual blocking when starting new conversations.
-- Existing SELECT policy ("Conversation participants can view conversations")
-- remains intact so prior conversation history stays readable.
DROP POLICY IF EXISTS "Eligible participants can start conversations"
ON public.conversations;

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

-- Enforce mutual blocking when sending new messages.
-- Existing SELECT policy ("Participants can read conversation messages")
-- remains intact so prior message history stays readable.
DROP POLICY IF EXISTS "Participants can send messages"
ON public.messages;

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


-- ============================================================================
-- 3. APPLICATION INSERTION HARDENING
-- ============================================================================

-- Enforces:
--   - Authenticated worker identity (not job owner), initial status = 'APPLIED',
--     and recruiter_notes IS NULL
--   - Job is PUBLISHED, open vacancy (filled_vacancies < vacancies), and not expired
--   - No mutual block between worker and recruiter
--   - Mandatory resume enforced when jobs.resume_requirement = 'MANDATORY'
--   - Attached resume belongs to authenticated worker
DROP POLICY IF EXISTS "Workers can apply to published jobs"
ON public.applications;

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


-- ============================================================================
-- 4. INTERVIEW PERMISSIONS HARDENING
-- ============================================================================

-- Remove overly permissive policy that allowed workers to insert interviews.
-- Preserves "Application participants can view interviews" (SELECT).
DROP POLICY IF EXISTS "Application participants can create interviews"
ON public.interviews;

DROP POLICY IF EXISTS "Recruiters can create interviews for own jobs"
ON public.interviews;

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

DROP POLICY IF EXISTS "Recruiters can update interviews for own jobs"
ON public.interviews;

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


-- ============================================================================
-- 5. JOB & USER REPORTS INTEGRITY
-- ============================================================================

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

DROP POLICY IF EXISTS "Users can submit reports"
ON public.job_reports;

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

DROP POLICY IF EXISTS "Admins can view all job reports"
ON public.job_reports;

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


-- ============================================================================
-- 6. AUDIT LOGS APPEND-ONLY PROTECTION & ADMIN READ ACCESS
-- ============================================================================

REVOKE ALL PRIVILEGES
ON TABLE public.audit_logs
FROM PUBLIC, anon, authenticated;

GRANT SELECT
ON TABLE public.audit_logs
TO authenticated;

GRANT SELECT, INSERT
ON TABLE public.audit_logs
TO service_role;

DROP POLICY IF EXISTS "Admins can view audit logs"
ON public.audit_logs;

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

DROP TRIGGER IF EXISTS protect_audit_logs_immutability
ON public.audit_logs;

CREATE TRIGGER protect_audit_logs_immutability
BEFORE UPDATE OR DELETE
ON public.audit_logs
FOR EACH ROW
EXECUTE FUNCTION public.protect_audit_logs_immutability();

COMMIT;

-- ============================================================================
-- COMPLETE ROLLBACK PROCEDURE (RUN ONLY IF REVERTING MIGRATION 017)
-- Restores exact policies, privileges, and table state prior to 017 without
-- dropping any public tables or deleting user data.
-- ============================================================================
-- BEGIN;
--
-- -- 1. Revert recruiter_profiles trigger, policies & constraint
-- DROP TRIGGER IF EXISTS protect_recruiter_verification_status ON public.recruiter_profiles;
-- DROP FUNCTION IF EXISTS public.protect_recruiter_verification_status();
-- DROP POLICY IF EXISTS "Admins can view all recruiter profiles" ON public.recruiter_profiles;
-- DROP POLICY IF EXISTS "Admins can moderate other recruiter profiles" ON public.recruiter_profiles;
-- ALTER TABLE public.recruiter_profiles
--   DROP CONSTRAINT IF EXISTS recruiter_profiles_verification_status_check;
-- REVOKE ALL ON FUNCTION public.is_privileged_or_other_admin(UUID) FROM PUBLIC, anon, authenticated, service_role;
-- DROP FUNCTION IF EXISTS public.is_privileged_or_other_admin(UUID);
--
-- -- 2. Restore original conversations & messages INSERT policies (003) and drop block helper
-- DROP POLICY IF EXISTS "Eligible participants can start conversations" ON public.conversations;
-- CREATE POLICY "Eligible participants can start conversations"
-- ON public.conversations FOR INSERT TO authenticated
-- WITH CHECK (
--     (worker_id = (SELECT auth.uid()) OR recruiter_id = (SELECT auth.uid()))
--     AND EXISTS (
--         SELECT 1 FROM public.jobs j
--         WHERE j.id = conversations.job_id
--           AND j.recruiter_id = conversations.recruiter_id
--           AND (
--               j.status = 'PUBLISHED'
--               OR EXISTS (
--                   SELECT 1 FROM public.applications a
--                   WHERE a.job_id = j.id AND a.worker_id = conversations.worker_id
--               )
--           )
--     )
-- );
--
-- DROP POLICY IF EXISTS "Participants can send messages" ON public.messages;
-- CREATE POLICY "Participants can send messages"
-- ON public.messages FOR INSERT TO authenticated
-- WITH CHECK (
--     sender_id = (SELECT auth.uid())
--     AND EXISTS (
--         SELECT 1 FROM public.conversations c
--         WHERE c.id = messages.conversation_id
--           AND (c.worker_id = (SELECT auth.uid()) OR c.recruiter_id = (SELECT auth.uid()))
--     )
-- );
--
-- -- 3. Restore original applications INSERT policy (002)
-- DROP POLICY IF EXISTS "Workers can apply to published jobs" ON public.applications;
-- CREATE POLICY "Workers can apply to published jobs"
-- ON public.applications FOR INSERT TO authenticated
-- WITH CHECK (
--     worker_id = (SELECT auth.uid())
--     AND EXISTS (
--         SELECT 1 FROM public.jobs j
--         WHERE j.id = applications.job_id
--           AND j.status = 'PUBLISHED'
--           AND j.filled_vacancies < j.vacancies
--           AND j.recruiter_id <> (SELECT auth.uid())
--     )
--     AND (
--         resume_id IS NULL
--         OR EXISTS (
--             SELECT 1 FROM public.resumes r
--             WHERE r.id = applications.resume_id AND r.worker_id = (SELECT auth.uid())
--         )
--     )
-- );
--
-- -- 4. Restore original interviews INSERT policy (002) and remove UPDATE policy
-- DROP POLICY IF EXISTS "Recruiters can update interviews for own jobs" ON public.interviews;
-- DROP POLICY IF EXISTS "Recruiters can create interviews for own jobs" ON public.interviews;
-- CREATE POLICY "Application participants can create interviews"
-- ON public.interviews FOR INSERT TO authenticated
-- WITH CHECK (
--     EXISTS (
--         SELECT 1 FROM public.applications a
--         JOIN public.jobs j ON j.id = a.job_id
--         WHERE a.id = interviews.application_id
--           AND (a.worker_id = (SELECT auth.uid()) OR j.recruiter_id = (SELECT auth.uid()))
--     )
-- );
--
-- -- Drop mutual-block helper & index after dependent policies are reverted
-- REVOKE ALL ON FUNCTION public.is_users_blocked(UUID, UUID) FROM PUBLIC, anon, authenticated, service_role;
-- DROP FUNCTION IF EXISTS public.is_users_blocked(UUID, UUID);
-- DROP INDEX IF EXISTS public.idx_user_blocks_blocked_user;
--
-- -- 5. Restore job_reports INSERT policy (003), drop admin policy & constraints
-- DROP POLICY IF EXISTS "Admins can view all job reports" ON public.job_reports;
-- DROP POLICY IF EXISTS "Users can submit reports" ON public.job_reports;
-- CREATE POLICY "Users can submit reports"
-- ON public.job_reports FOR INSERT TO authenticated
-- WITH CHECK (reporter_id = (SELECT auth.uid()));
-- ALTER TABLE public.job_reports
--   DROP CONSTRAINT IF EXISTS job_reports_target_required,
--   DROP CONSTRAINT IF EXISTS job_reports_no_self_report;
--
-- -- 6. Revert audit_logs trigger, policy & grants back to 004 defaults
-- DROP TRIGGER IF EXISTS protect_audit_logs_immutability ON public.audit_logs;
-- DROP FUNCTION IF EXISTS public.protect_audit_logs_immutability();
-- DROP POLICY IF EXISTS "Admins can view audit logs" ON public.audit_logs;
-- REVOKE SELECT ON TABLE public.audit_logs FROM authenticated;
-- GRANT ALL PRIVILEGES ON TABLE public.audit_logs TO anon, authenticated, service_role;
--
-- COMMIT;
