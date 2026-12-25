-- ============================================================================
-- Migration 021: Remaining Database, Backend & Frontend Integration
-- Depends on: Migrations 001-020 (specifically 001, 002, 003, 004, 008, 011, 014, 017, 019)
--
-- Purpose:
--   1. Recruiter applicant evaluation RPCs (get_application_applicant_profile,
--      get_recruiter_applicants_summary) exposing job-relevant applicant
--      skills, interests, experience, and availability to the owning recruiter
--      only, excluding blocked pairs and private PII (phone/email).
--   2. Worker-facing public recruiter summary RPC (get_public_job_recruiter_summary)
--      returning verified public employer metadata, rating aggregates, and
--      review snippets without exposing verification notes, documents, or admin notes.
--   3. Complete recruiter ownership RLS (UPDATE + DELETE) on public.job_translations
--      plus updated_at tracking and immutable job_id guard.
--   4. Create persistent public.support_requests table (no existing table stores
--      authenticated user help/support tickets) with strict RLS and audit protection.
--   5. Add admin/server reconcile_failed_job_notifications(p_limit) RPC to retry
--      JOB_NOTIFICATION_DISPATCH_FAILED entries idempotently without duplicates.
--   6. Populate public.countries.default_timezone only for countries with a single
--      well-established primary IANA zone (leaving multi-zone countries NULL).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RECRUITER ACCESS TO APPLICANT PROFILE INFORMATION (OWNED JOBS ONLY)
-- ----------------------------------------------------------------------------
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

    SELECT a.*
    INTO v_app
    FROM public.applications a
    WHERE a.id = p_application_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT j.recruiter_id
    INTO v_recruiter_id
    FROM public.jobs j
    WHERE j.id = v_app.job_id;

    IF v_recruiter_id IS NULL OR v_recruiter_id <> v_uid THEN
        RAISE EXCEPTION 'Only the owning recruiter can view this applicant profile'
            USING ERRCODE = '42501';
    END IF;

    IF v_app.status = 'WITHDRAWN' THEN
        RAISE EXCEPTION 'Applicant profile access is restricted for withdrawn applications'
            USING ERRCODE = '42501';
    END IF;

    IF public.is_users_blocked(v_uid, v_app.worker_id) THEN
        RAISE EXCEPTION 'Applicant profile access restricted due to mutual block'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_profile FROM public.profiles p WHERE p.id = v_app.worker_id;
    SELECT * INTO v_wp FROM public.worker_profiles wp WHERE wp.user_id = v_app.worker_id;

    v_is_visible := COALESCE(v_wp.profile_visibility, TRUE);

    SELECT
        wa.availability_status,
        wa.available_from,
        wa.available_until,
        wa.preferred_days,
        wa.preferred_hours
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
            )
            ORDER BY s.name
        ),
        '[]'::jsonb
    )
    INTO v_skills
    FROM public.user_skills us
    JOIN public.skills s ON s.id = us.skill_id
    WHERE us.user_id = v_app.worker_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'interest_id', i.id,
                'name', i.name,
                'category', i.category
            )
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

ALTER FUNCTION public.get_application_applicant_profile(UUID)
OWNER TO postgres;

REVOKE ALL ON FUNCTION public.get_application_applicant_profile(UUID)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_application_applicant_profile(UUID)
TO authenticated;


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
                )
                ORDER BY s.name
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

ALTER FUNCTION public.get_recruiter_applicants_summary(UUID[])
OWNER TO postgres;

REVOKE ALL ON FUNCTION public.get_recruiter_applicants_summary(UUID[])
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_recruiter_applicants_summary(UUID[])
TO authenticated;


-- ----------------------------------------------------------------------------
-- 2. WORKER ACCESS TO PUBLIC RECRUITER INFORMATION & REVIEWS
-- ----------------------------------------------------------------------------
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
                SELECT 1
                FROM public.applications a
                WHERE a.job_id = v_job.id
                  AND a.worker_id = v_uid
            )
        ) THEN
            RETURN NULL;
        END IF;
    END IF;

    IF v_uid IS NOT NULL AND v_uid <> v_job.recruiter_id THEN
        IF EXISTS (
            SELECT 1
            FROM public.user_blocks ub
            WHERE (ub.blocker_id = v_uid AND ub.blocked_user_id = v_job.recruiter_id)
               OR (ub.blocker_id = v_job.recruiter_id AND ub.blocked_user_id = v_uid)
        ) THEN
            RETURN jsonb_build_object('blocked', TRUE);
        END IF;
    END IF;

    SELECT *
    INTO v_rp
    FROM public.recruiter_profiles rp
    WHERE rp.user_id = v_job.recruiter_id;

    SELECT COUNT(*)
    INTO v_completed_hires
    FROM public.employment_records er
    WHERE er.recruiter_id = v_job.recruiter_id
      AND er.employment_status = 'COMPLETED';

    SELECT COUNT(*), ROUND(AVG(r.rating)::numeric, 2)
    INTO v_review_count, v_avg_rating
    FROM public.reviews r
    WHERE r.reviewee_id = v_job.recruiter_id;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', rev.id,
                'rating', rev.rating,
                'comment', rev.comment,
                'created_at', rev.created_at
            )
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

ALTER FUNCTION public.get_public_job_recruiter_summary(UUID)
OWNER TO postgres;

REVOKE ALL ON FUNCTION public.get_public_job_recruiter_summary(UUID)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_public_job_recruiter_summary(UUID)
TO anon, authenticated;


-- ----------------------------------------------------------------------------
-- 3. JOB TRANSLATION UPDATE & DELETE POLICIES (OWNING RECRUITERS ONLY)
-- ----------------------------------------------------------------------------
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
        RAISE EXCEPTION 'Job translation job_id cannot be reassigned'
            USING ERRCODE = '42501';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.protect_job_translation_integrity()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_protect_job_translation_integrity ON public.job_translations;

CREATE TRIGGER trg_protect_job_translation_integrity
BEFORE UPDATE ON public.job_translations
FOR EACH ROW
EXECUTE FUNCTION public.protect_job_translation_integrity();

DROP POLICY IF EXISTS "Recruiters can update translations of own jobs" ON public.job_translations;

CREATE POLICY "Recruiters can update translations of own jobs"
ON public.job_translations FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.jobs j
        WHERE j.id = job_translations.job_id
          AND j.recruiter_id = (SELECT auth.uid())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.jobs j
        WHERE j.id = job_translations.job_id
          AND j.recruiter_id = (SELECT auth.uid())
    )
);

DROP POLICY IF EXISTS "Recruiters can delete translations of own jobs" ON public.job_translations;

CREATE POLICY "Recruiters can delete translations of own jobs"
ON public.job_translations FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.jobs j
        WHERE j.id = job_translations.job_id
          AND j.recruiter_id = (SELECT auth.uid())
    )
);


-- ----------------------------------------------------------------------------
-- 4. SUPPORT REQUEST TICKETING (public.support_requests)
-- ----------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS idx_support_requests_user
ON public.support_requests(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_requests_status
ON public.support_requests(status, created_at DESC);

ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.support_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.support_requests TO authenticated;

DROP POLICY IF EXISTS "Users can view own support requests" ON public.support_requests;

CREATE POLICY "Users can view own support requests"
ON public.support_requests FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Admins can view all support requests" ON public.support_requests;

CREATE POLICY "Admins can view all support requests"
ON public.support_requests FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
);

DROP POLICY IF EXISTS "Users can submit own support requests" ON public.support_requests;

CREATE POLICY "Users can submit own support requests"
ON public.support_requests FOR INSERT
TO authenticated
WITH CHECK (
    user_id = (SELECT auth.uid())
    AND status = 'OPEN'
    AND admin_notes IS NULL
    AND resolved_by IS NULL
    AND resolved_at IS NULL
);


-- ----------------------------------------------------------------------------
-- 4B. VACANCY COUNT INSERT INTEGRITY GUARD ON public.jobs (006 COMPLEMENT)
-- ----------------------------------------------------------------------------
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

ALTER FUNCTION public.guard_initial_job_vacancy_count()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_guard_initial_job_vacancy_count ON public.jobs;

CREATE TRIGGER trg_guard_initial_job_vacancy_count
BEFORE INSERT ON public.jobs
FOR EACH ROW
EXECUTE FUNCTION public.guard_initial_job_vacancy_count();


-- ----------------------------------------------------------------------------
-- 5. FAILED JOB-NOTIFICATION RECONCILIATION RPC (ADMIN / SERVER ONLY)
-- ----------------------------------------------------------------------------
-- Supports fast, index-backed lookups for failed/reconciled/exhausted episodes
-- without introducing an extra table.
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
    -- Strict server / verified ADMIN check; never accepts anonymous or ordinary
    -- users, and never mutates request.jwt.claims or request.jwt.claim.role.
    IF v_jwt_role IS DISTINCT FROM 'service_role' THEN
        IF v_jwt_role IS DISTINCT FROM 'authenticated'
           OR v_uid IS NULL
           OR NOT EXISTS (
               SELECT 1
               FROM public.user_roles ur
               WHERE ur.user_id = v_uid
                 AND ur.role = 'ADMIN'
           ) THEN
            RAISE EXCEPTION 'Administrator or server authorization required to reconcile notifications'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Serialize concurrent reconciliation runs within transaction scope
    PERFORM pg_advisory_xact_lock(hashtext('worksphere_reconcile_failed_job_notifications'));

    FOR v_rec IN
        WITH latest_failures AS (
            SELECT DISTINCT ON (al.entity_id)
                al.entity_id AS job_id,
                al.created_at AS failed_at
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
        SELECT
            pf.job_id,
            pf.failed_at,
            pf.attempt_count
        FROM pending_failures pf
        WHERE pf.attempt_count < v_max_attempts
        -- Process fresh failures before retries so stuck jobs cannot starve newer ones
        ORDER BY pf.attempt_count ASC, pf.failed_at ASC, pf.job_id ASC
        LIMIT v_safe_limit
    LOOP
        v_processed_jobs := v_processed_jobs + 1;
        v_err_state := NULL;

        BEGIN
            SELECT public._dispatch_matching_job_notifications_internal(v_rec.job_id)
            INTO v_notified;

            v_total_notified := v_total_notified + COALESCE(v_notified, 0);

            INSERT INTO public.audit_logs (
                actor_user_id,
                action,
                entity_type,
                entity_id,
                metadata
            ) VALUES (
                v_uid,
                'JOB_NOTIFICATION_RECONCILED',
                'jobs',
                v_rec.job_id,
                jsonb_build_object(
                    'notified_count', COALESCE(v_notified, 0),
                    'failed_at', v_rec.failed_at,
                    'attempt', v_rec.attempt_count + 1
                )
            );
        EXCEPTION WHEN OTHERS THEN
            v_err_state := SQLSTATE;
            v_failed_retries := v_failed_retries + 1;
        END;

        IF v_err_state IS NOT NULL THEN
            v_next_attempt := v_rec.attempt_count + 1;

            INSERT INTO public.audit_logs (
                actor_user_id,
                action,
                entity_type,
                entity_id,
                metadata
            ) VALUES (
                v_uid,
                'JOB_NOTIFICATION_RECONCILE_FAILED',
                'jobs',
                v_rec.job_id,
                jsonb_build_object(
                    'error', v_err_state,
                    'failed_at', v_rec.failed_at,
                    'attempt', v_next_attempt
                )
            );

            IF v_next_attempt >= v_max_attempts THEN
                v_exhausted_jobs := v_exhausted_jobs + 1;

                INSERT INTO public.audit_logs (
                    actor_user_id,
                    action,
                    entity_type,
                    entity_id,
                    metadata
                ) VALUES (
                    v_uid,
                    'JOB_NOTIFICATION_RECONCILE_EXHAUSTED',
                    'jobs',
                    v_rec.job_id,
                    jsonb_build_object(
                        'last_error', v_err_state,
                        'failed_at', v_rec.failed_at,
                        'attempts', v_next_attempt
                    )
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

ALTER FUNCTION public.reconcile_failed_job_notifications(INTEGER)
OWNER TO postgres;

REVOKE ALL ON FUNCTION public.reconcile_failed_job_notifications(INTEGER)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.reconcile_failed_job_notifications(INTEGER)
TO authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 6. CONSERVATIVE SINGLE-ZONE COUNTRY TIMEZONE SEED COMPLETION
-- ----------------------------------------------------------------------------
-- Populates default_timezone ONLY for countries/territories with an
-- unambiguous single standard primary IANA time zone. Multi-timezone countries
-- (US, CA, AU, BR, RU, MX, ES, PT, ID, etc.) intentionally remain NULL.
DO $$
DECLARE
    v_tz_mappings CONSTANT jsonb := '[
        ["AE", "Asia/Dubai"],
        ["AT", "Europe/Vienna"],
        ["BD", "Asia/Dhaka"],
        ["BE", "Europe/Brussels"],
        ["BH", "Asia/Bahrain"],
        ["BO", "America/La_Paz"],
        ["CH", "Europe/Zurich"],
        ["CO", "America/Bogota"],
        ["CZ", "Europe/Prague"],
        ["DE", "Europe/Berlin"],
        ["DK", "Europe/Copenhagen"],
        ["EG", "Africa/Cairo"],
        ["FI", "Europe/Helsinki"],
        ["FR", "Europe/Paris"],
        ["GB", "Europe/London"],
        ["GR", "Europe/Athens"],
        ["HK", "Asia/Hong_Kong"],
        ["HU", "Europe/Budapest"],
        ["IE", "Europe/Dublin"],
        ["IL", "Asia/Jerusalem"],
        ["IN", "Asia/Kolkata"],
        ["IT", "Europe/Rome"],
        ["JO", "Asia/Amman"],
        ["JP", "Asia/Tokyo"],
        ["KE", "Africa/Nairobi"],
        ["KR", "Asia/Seoul"],
        ["KW", "Asia/Kuwait"],
        ["LB", "Asia/Beirut"],
        ["LK", "Asia/Colombo"],
        ["MY", "Asia/Kuala_Lumpur"],
        ["NG", "Africa/Lagos"],
        ["NL", "Europe/Amsterdam"],
        ["NO", "Europe/Oslo"],
        ["NP", "Asia/Kathmandu"],
        ["NZ", "Pacific/Auckland"],
        ["OM", "Asia/Muscat"],
        ["PE", "America/Lima"],
        ["PH", "Asia/Manila"],
        ["PK", "Asia/Karachi"],
        ["PL", "Europe/Warsaw"],
        ["PY", "America/Asuncion"],
        ["QA", "Asia/Qatar"],
        ["RO", "Europe/Bucharest"],
        ["SA", "Asia/Riyadh"],
        ["SE", "Europe/Stockholm"],
        ["SG", "Asia/Singapore"],
        ["TH", "Asia/Bangkok"],
        ["TR", "Europe/Istanbul"],
        ["TW", "Asia/Taipei"],
        ["UY", "America/Montevideo"],
        ["VN", "Asia/Ho_Chi_Minh"],
        ["ZA", "Africa/Johannesburg"]
    ]'::jsonb;
BEGIN
    UPDATE public.countries c
    SET default_timezone = m.tz
    FROM (
        SELECT
            elem ->> 0 AS cc,
            elem ->> 1 AS tz
        FROM jsonb_array_elements(v_tz_mappings) AS elem
    ) m
    WHERE c.country_code = m.cc
      AND c.default_timezone IS DISTINCT FROM m.tz;
END;
$$;

COMMIT;

-- ============================================================================
-- ROLLBACK PROCEDURE (Run manually in staging/production only if reverting 021)
-- ============================================================================
-- BEGIN;
--   DROP FUNCTION IF EXISTS public.reconcile_failed_job_notifications(INTEGER);
--   DROP INDEX IF EXISTS public.idx_audit_logs_job_notif_dispatch;
--   DROP TRIGGER IF EXISTS trg_guard_initial_job_vacancy_count ON public.jobs;
--   DROP FUNCTION IF EXISTS public.guard_initial_job_vacancy_count();
--   DROP POLICY IF EXISTS "Users can submit own support requests" ON public.support_requests;
--   DROP POLICY IF EXISTS "Admins can view all support requests" ON public.support_requests;
--   DROP POLICY IF EXISTS "Users can view own support requests" ON public.support_requests;
--   DROP TABLE IF EXISTS public.support_requests;
--
--   DROP POLICY IF EXISTS "Recruiters can delete translations of own jobs" ON public.job_translations;
--   DROP POLICY IF EXISTS "Recruiters can update translations of own jobs" ON public.job_translations;
--   DROP TRIGGER IF EXISTS trg_protect_job_translation_integrity ON public.job_translations;
--   DROP FUNCTION IF EXISTS public.protect_job_translation_integrity();
--   ALTER TABLE public.job_translations DROP COLUMN IF EXISTS updated_at;
--
--   DROP FUNCTION IF EXISTS public.get_public_job_recruiter_summary(UUID);
--   DROP FUNCTION IF EXISTS public.get_recruiter_applicants_summary(UUID[]);
--   DROP FUNCTION IF EXISTS public.get_application_applicant_profile(UUID);
-- COMMIT;
