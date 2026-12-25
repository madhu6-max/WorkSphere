-- ============================================================================
-- Migration 019: Notifications, Notification Preferences & Realtime Integration
-- Depends on: Migrations 001-018 (specifically 001, 002, 003, 005, 006, 007, 017, 018)
--
-- Purpose:
--   1. Extend public.notification_preferences with interview, hiring, and
--      trust/safety category toggles while preserving existing columns.
--   2. Enforce column immutability (is_read-only client updates) and unique
--      duplicate prevention (uq_notifications_job_match_once) on public.notifications.
--   3. Enforce user notification preferences and active account status centrally
--      in PostgreSQL prior to inserting any notification row.
--   4. Automatically notify eligible matching workers when a new job is
--      successfully published (considering skills, category/interests, location,
--      work type, availability, preferences, account status, and mutual blocking)
--      while suppressing drafts, edits, republish duplicates, and self-matches.
--   5. Emit preference-aware notifications for new applications, interviews,
--      messages, and employment lifecycle changes.
--   6. Ensure public.notifications is included in supabase_realtime.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTEND EXISTING NOTIFICATION PREFERENCES SCHEMA
-- ----------------------------------------------------------------------------
ALTER TABLE public.notification_preferences
ADD COLUMN IF NOT EXISTS interview_updates_enabled BOOLEAN NOT NULL DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS hiring_updates_enabled BOOLEAN NOT NULL DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS trust_safety_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- ----------------------------------------------------------------------------
-- 2. DUPLICATE PREVENTION & SECURITY HARDENING ON public.notifications
-- ----------------------------------------------------------------------------
-- Safely deduplicate any pre-existing auto-match rows before creating the
-- partial unique index so deployment never fails on historical duplicates.
DELETE FROM public.notifications n
USING (
    SELECT
        id,
        ROW_NUMBER() OVER (
            PARTITION BY user_id, related_job_id
            ORDER BY is_read DESC, created_at ASC, id ASC
        ) AS rn
    FROM public.notifications
    WHERE related_job_id IS NOT NULL
      AND notification_type IN ('NEW_MATCHING_JOB', 'URGENT_JOB_MATCH')
) dup
WHERE n.id = dup.id
  AND dup.rn > 1;

-- Prevent duplicate job-match notifications per worker and job even across
-- republishing, retries, or direct dispatch calls.
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_job_match_once
ON public.notifications (user_id, related_job_id)
WHERE related_job_id IS NOT NULL
  AND notification_type IN ('NEW_MATCHING_JOB', 'URGENT_JOB_MATCH');

-- Reinforce table grants cleanly (003 already omits INSERT/DELETE policies
-- for anon/authenticated, and revoking direct INSERT/DELETE prevents bypasses).
REVOKE INSERT, DELETE, TRUNCATE ON TABLE public.notifications FROM anon, authenticated;

-- Protect ownership and notification content from client-side UPDATE tampering
-- (REST PATCH can only toggle is_read for notifications belonging to auth.uid()).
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

ALTER FUNCTION public.protect_notifications_immutability()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_protect_notifications_immutability ON public.notifications;

CREATE TRIGGER trg_protect_notifications_immutability
BEFORE UPDATE ON public.notifications
FOR EACH ROW
EXECUTE FUNCTION public.protect_notifications_immutability();

-- ----------------------------------------------------------------------------
-- 3. CENTRAL PREFERENCE & ACCOUNT STATUS CHECKER
-- ----------------------------------------------------------------------------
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

    -- Block cross-user preference probing from direct client RPC calls while
    -- allowing triggers (pg_trigger_depth() > 0) and service_role operations.
    IF pg_trigger_depth() = 0
       AND v_jwt_role IS DISTINCT FROM 'service_role'
       AND v_uid IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized notification preference lookup'
            USING ERRCODE = '42501';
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

    SELECT *
    INTO v_pref
    FROM public.notification_preferences np
    WHERE np.user_id = p_user_id;

    -- When no preference row exists yet, schema defaults apply (INSTANT + enabled).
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
        'HIRING_OFFER_RECEIVED',
        'HIRING_OFFER_CONFIRMED',
        'EMPLOYMENT_JOINED',
        'EMPLOYMENT_COMPLETED',
        'EMPLOYMENT_CANCELLED'
    ) THEN
        RETURN COALESCE(v_pref.hiring_updates_enabled, TRUE);
    ELSIF v_type IN (
        'VERIFICATION_UPDATE',
        'VERIFICATION_APPROVED',
        'VERIFICATION_REJECTED',
        'DISPUTE_SUBMITTED',
        'DISPUTE_RESOLVED',
        'DISPUTE_UPDATE',
        'APPEAL_UPDATE',
        'REPORT_UPDATE',
        'MODERATION_UPDATE',
        'ACCOUNT_ALERT'
    ) THEN
        RETURN COALESCE(v_pref.trust_safety_enabled, TRUE);
    END IF;

    RETURN TRUE;
END;
$$;

ALTER FUNCTION public.is_notification_enabled_for_user(UUID, TEXT)
OWNER TO postgres;

REVOKE ALL ON FUNCTION public.is_notification_enabled_for_user(UUID, TEXT)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_notification_enabled_for_user(UUID, TEXT)
TO authenticated, service_role;

-- Enforce user notification preferences and active account check centrally on INSERT.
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

ALTER FUNCTION public.filter_notifications_by_preferences()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_filter_notifications_by_preferences ON public.notifications;

CREATE TRIGGER trg_filter_notifications_by_preferences
BEFORE INSERT ON public.notifications
FOR EACH ROW
EXECUTE FUNCTION public.filter_notifications_by_preferences();

-- ----------------------------------------------------------------------------
-- 4. AUTOMATIC NEW-JOB MATCHING & WORKER NOTIFICATION DISPATCHER
-- ----------------------------------------------------------------------------
-- Private internal matching dispatcher revoked from PUBLIC/anon/authenticated,
-- invoked exclusively by postgres-owned SECURITY DEFINER entrypoints
-- (`notify_matching_workers_for_job` and `reconcile_failed_job_notifications`)
-- without mutating JWT claims or caller identity.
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

    SELECT *
    INTO v_job
    FROM public.jobs j
    WHERE j.id = p_job_id;

    IF NOT FOUND THEN
        RETURN 0;
    END IF;

    -- Do not notify for drafts, unpublished, filled, closed, paused, or expired jobs.
    IF v_job.status <> 'PUBLISHED' THEN
        RETURN 0;
    END IF;

    IF v_job.filled_vacancies >= v_job.vacancies THEN
        RETURN 0;
    END IF;

    IF v_job.expires_at IS NOT NULL AND v_job.expires_at <= NOW() THEN
        RETURN 0;
    END IF;

    SELECT jc.name
    INTO v_cat_name
    FROM public.job_categories jc
    WHERE jc.id = v_job.category_id;

    SELECT COUNT(*)
    INTO v_job_skill_count
    FROM public.job_skills js
    WHERE js.job_id = v_job.id;

    SELECT
        COUNT(*) > 0,
        BOOL_OR(jsch.day_of_week IN (0, 6) AND COALESCE(jsch.is_holiday, FALSE) = FALSE)
    INTO v_has_schedules, v_has_weekend_schedule
    FROM public.job_schedules jsch
    WHERE jsch.job_id = v_job.id;

    v_notif_type := CASE
        WHEN COALESCE(v_job.urgent, FALSE) THEN 'URGENT_JOB_MATCH'
        ELSE 'NEW_MATCHING_JOB'
    END;

    v_location_label := NULLIF(
        CONCAT_WS(', ', NULLIF(BTRIM(v_job.city), ''), NULLIF(BTRIM(v_job.country_code), '')),
        ''
    );

    WITH candidate_workers AS (
        SELECT
            wp.user_id,
            -- Skill match count against job_skills
            (
                SELECT COUNT(*)
                FROM public.user_skills us
                JOIN public.job_skills js ON js.skill_id = us.skill_id
                WHERE us.user_id = wp.user_id
                  AND js.job_id = v_job.id
            ) AS skill_overlap,
            -- Interest/category match against job_categories or custom_category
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
            (
                v_job.city IS NOT NULL
                AND wp.preferred_city IS NOT NULL
                AND LOWER(BTRIM(wp.preferred_city)) = LOWER(BTRIM(v_job.city))
            ) AS city_match,
            (
                v_job.country_code IS NOT NULL
                AND UPPER(COALESCE(NULLIF(BTRIM(wp.preferred_country), ''), NULLIF(BTRIM(p.country_code), ''), '')) = UPPER(BTRIM(v_job.country_code))
            ) AS country_match,
            (
                v_job.employment_type IS NOT NULL
                AND wp.preferred_job_types IS NOT NULL
                AND v_job.employment_type = ANY(wp.preferred_job_types)
            ) AS type_match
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
          -- Must hold JOB_SEEKER role and have an active, non-suspended auth account
          AND EXISTS (
              SELECT 1
              FROM public.user_roles ur
              WHERE ur.user_id = wp.user_id
                AND ur.role = 'JOB_SEEKER'
          )
          AND au.deleted_at IS NULL
          AND (au.banned_until IS NULL OR au.banned_until <= NOW())
          -- Availability checks
          AND COALESCE(UPPER(wp.availability_status), 'AVAILABLE') NOT IN (
              'UNAVAILABLE', 'TEMPORARILY_UNAVAILABLE', 'EMPLOYED', 'INACTIVE', 'SUSPENDED'
          )
          AND COALESCE(wa.availability_status, 'AVAILABLE') NOT IN (
              'TEMPORARILY_UNAVAILABLE', 'EMPLOYED'
          )
          AND NOT (
              COALESCE(wa.availability_status, '') = 'PART_TIME_ONLY'
              AND v_job.employment_type = 'FULL_TIME'
          )
          AND NOT (
              COALESCE(wa.availability_status, '') = 'WEEKENDS_ONLY'
              AND v_has_schedules
              AND NOT COALESCE(v_has_weekend_schedule, FALSE)
          )
          -- Work-type preference compatibility when worker specified preferred types
          AND (
              v_job.employment_type IS NULL
              OR wp.preferred_job_types IS NULL
              OR COALESCE(cardinality(wp.preferred_job_types), 0) = 0
              OR v_job.employment_type = ANY(wp.preferred_job_types)
          )
          -- Location compatibility unless REMOTE or willing to relocate
          AND (
              v_job.work_mode = 'REMOTE'
              OR v_job.country_code IS NULL
              OR wp.preferred_country IS NULL
              OR UPPER(BTRIM(wp.preferred_country)) = UPPER(BTRIM(v_job.country_code))
              OR COALESCE(wp.willing_to_relocate, FALSE) = TRUE
          )
          -- Respect mutual blocking in both directions
          AND NOT EXISTS (
              SELECT 1
              FROM public.user_blocks ub
              WHERE (ub.blocker_id = wp.user_id AND ub.blocked_user_id = v_job.recruiter_id)
                 OR (ub.blocker_id = v_job.recruiter_id AND ub.blocked_user_id = wp.user_id)
          )
          -- Respect worker notification preferences
          AND COALESCE(np.frequency, 'INSTANT') <> 'OFF'
          AND (
              (v_notif_type = 'URGENT_JOB_MATCH' AND COALESCE(np.urgent_jobs_enabled, TRUE) = TRUE)
              OR (v_notif_type = 'NEW_MATCHING_JOB' AND COALESCE(np.matching_jobs_enabled, TRUE) = TRUE)
          )
          -- Duplicate prevention
          AND NOT EXISTS (
              SELECT 1
              FROM public.notifications n
              WHERE n.user_id = wp.user_id
                AND n.related_job_id = v_job.id
                AND n.notification_type IN ('NEW_MATCHING_JOB', 'URGENT_JOB_MATCH')
          )
    ),
    scored_matches AS (
        SELECT
            cw.user_id,
            (
                LEAST(40, cw.skill_overlap * 20)
                + CASE WHEN cw.interest_match THEN 20 ELSE 0 END
                + CASE WHEN cw.city_match THEN 25 WHEN cw.country_match OR v_job.work_mode = 'REMOTE' THEN 15 ELSE 0 END
                + CASE WHEN cw.type_match THEN 15 ELSE 0 END
                + 10
            ) AS match_score,
            cw.skill_overlap
        FROM candidate_workers cw
        WHERE (
            (v_job_skill_count > 0 AND (cw.skill_overlap > 0 OR cw.interest_match))
            OR (
                v_job_skill_count = 0
                AND (
                    cw.interest_match
                    OR cw.city_match
                    OR (cw.country_match AND cw.type_match)
                    OR (v_job.work_mode = 'REMOTE' AND cw.type_match)
                )
            )
        )
    )
    INSERT INTO public.notifications (
        user_id,
        notification_type,
        title,
        message,
        related_job_id,
        is_read
    )
    SELECT
        sm.user_id,
        v_notif_type,
        CASE
            WHEN v_notif_type = 'URGENT_JOB_MATCH' THEN 'Urgent job matching your profile'
            ELSE 'New job matching your profile'
        END,
        '"' || LEFT(COALESCE(v_job.title, 'Job Opportunity'), 120) || '"' ||
        CASE WHEN v_location_label IS NOT NULL THEN ' in ' || v_location_label ELSE '' END ||
        ' matches your skills, interests, or work preferences.',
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

ALTER FUNCTION public._dispatch_matching_job_notifications_internal(UUID)
OWNER TO postgres;

REVOKE ALL ON FUNCTION public._dispatch_matching_job_notifications_internal(UUID)
FROM PUBLIC, anon, authenticated;

-- Public authenticated/service-role dispatcher (trigger depth > 0, owning
-- recruiter, or service_role).
CREATE OR REPLACE FUNCTION public.notify_matching_workers_for_job(
    p_job_id UUID
)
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

    SELECT j.recruiter_id
    INTO v_recruiter_id
    FROM public.jobs j
    WHERE j.id = p_job_id;

    IF NOT FOUND THEN
        IF pg_trigger_depth() = 0 AND v_jwt_role = 'authenticated' THEN
            RAISE EXCEPTION 'Job not found' USING ERRCODE = 'P0002';
        END IF;
        RETURN 0;
    END IF;

    IF pg_trigger_depth() = 0 AND v_jwt_role IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL OR v_recruiter_id <> v_uid THEN
            RAISE EXCEPTION 'Only the owning recruiter or server can dispatch job notifications'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN public._dispatch_matching_job_notifications_internal(p_job_id);
END;
$$;

ALTER FUNCTION public.notify_matching_workers_for_job(UUID)
OWNER TO postgres;

REVOKE ALL ON FUNCTION public.notify_matching_workers_for_job(UUID)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.notify_matching_workers_for_job(UUID)
TO authenticated, service_role;

-- Trigger wrapper for newly published jobs (initial publish only; skips
-- drafts, live edits to published jobs, and repeated unpauses).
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
        INSERT INTO public.audit_logs (
            actor_user_id,
            action,
            entity_type,
            entity_id,
            metadata
        ) VALUES (
            NEW.recruiter_id,
            'JOB_NOTIFICATION_DISPATCH_FAILED',
            'jobs',
            NEW.id,
            jsonb_build_object('error', SQLSTATE)
        );
    END;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_job_published_notifications()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_notify_job_published ON public.jobs;

CREATE TRIGGER trg_notify_job_published
AFTER INSERT OR UPDATE OF status ON public.jobs
FOR EACH ROW
EXECUTE FUNCTION public.handle_job_published_notifications();

-- ----------------------------------------------------------------------------
-- 5. EVENT TRIGGERS FOR APPLICATIONS, INTERVIEWS, MESSAGES & HIRING LIFECYCLE
-- ----------------------------------------------------------------------------

-- A. Notify recruiter when a new application is submitted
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
        SELECT j.recruiter_id, j.title
        INTO v_recruiter_id, v_job_title
        FROM public.jobs j
        WHERE j.id = NEW.job_id;

        IF v_recruiter_id IS NOT NULL
           AND v_recruiter_id <> NEW.worker_id
           AND NOT EXISTS (
               SELECT 1
               FROM public.user_blocks ub
               WHERE (ub.blocker_id = NEW.worker_id AND ub.blocked_user_id = v_recruiter_id)
                  OR (ub.blocker_id = v_recruiter_id AND ub.blocked_user_id = NEW.worker_id)
           ) THEN
            INSERT INTO public.notifications (
                user_id,
                notification_type,
                title,
                message,
                related_job_id
            ) VALUES (
                v_recruiter_id,
                'APPLICATION_SUBMITTED',
                'New application received',
                'A candidate applied for "' || LEFT(COALESCE(v_job_title, 'your job posting'), 120) || '".',
                NEW.job_id
            );
        END IF;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_application_submitted_notification()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_notify_application_submitted ON public.applications;

CREATE TRIGGER trg_notify_application_submitted
AFTER INSERT ON public.applications
FOR EACH ROW
EXECUTE FUNCTION public.handle_application_submitted_notification();

-- B. Notify applicant when an interview is scheduled, rescheduled, or cancelled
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
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.id = NEW.application_id;

        IF v_worker_id IS NULL THEN
            RETURN NEW;
        END IF;

        -- If worker withdrew or was already rejected, avoid duplicate noise on cascading cancel.
        IF TG_OP = 'UPDATE' AND NEW.status = 'CANCELLED' AND v_app_status IN ('WITHDRAWN', 'REJECTED') THEN
            RETURN NEW;
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.user_blocks ub
            WHERE (ub.blocker_id = v_worker_id AND ub.blocked_user_id = v_recruiter_id)
               OR (ub.blocker_id = v_recruiter_id AND ub.blocked_user_id = v_worker_id)
        ) THEN
            RETURN NEW;
        END IF;

        IF TG_OP = 'INSERT' THEN
            v_notif_type := 'INTERVIEW_SCHEDULED';
            v_title := 'Interview scheduled';
        ELSIF NEW.status = 'CANCELLED' THEN
            v_notif_type := 'INTERVIEW_CANCELLED';
            v_title := 'Interview cancelled';
        ELSIF NEW.status = 'COMPLETED' THEN
            v_notif_type := 'INTERVIEW_COMPLETED';
            v_title := 'Interview completed';
        ELSE
            v_notif_type := 'INTERVIEW_RESCHEDULED';
            v_title := 'Interview rescheduled';
        END IF;

        INSERT INTO public.notifications (
            user_id,
            notification_type,
            title,
            message,
            related_job_id
        ) VALUES (
            v_worker_id,
            v_notif_type,
            v_title,
            v_title || ' for "' || LEFT(COALESCE(v_job_title, 'your application'), 120) || '".',
            v_job_id
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_interview_notification()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_notify_interview_event ON public.interviews;

CREATE TRIGGER trg_notify_interview_event
AFTER INSERT OR UPDATE OF status, scheduled_at, time_zone, interview_mode, meeting_link, location ON public.interviews
FOR EACH ROW
EXECUTE FUNCTION public.handle_interview_notification();

-- C. Notify recipient on new message (omits message text from preview for privacy)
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
        SELECT *
        INTO v_conv
        FROM public.conversations c
        WHERE c.id = NEW.conversation_id;

        IF NOT FOUND THEN
            RETURN NEW;
        END IF;

        v_recipient_id := CASE
            WHEN NEW.sender_id = v_conv.worker_id THEN v_conv.recruiter_id
            ELSE v_conv.worker_id
        END;

        IF v_recipient_id IS NULL OR v_recipient_id = NEW.sender_id THEN
            RETURN NEW;
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.user_blocks ub
            WHERE (ub.blocker_id = v_conv.worker_id AND ub.blocked_user_id = v_conv.recruiter_id)
               OR (ub.blocker_id = v_conv.recruiter_id AND ub.blocked_user_id = v_conv.worker_id)
        ) THEN
            RETURN NEW;
        END IF;

        SELECT j.title
        INTO v_job_title
        FROM public.jobs j
        WHERE j.id = v_conv.job_id;

        INSERT INTO public.notifications (
            user_id,
            notification_type,
            title,
            message,
            related_job_id
        ) VALUES (
            v_recipient_id,
            'NEW_MESSAGE',
            'New message received',
            'You received a new message regarding "' || LEFT(COALESCE(v_job_title, 'a job conversation'), 120) || '".',
            v_conv.job_id
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_message_notification()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_notify_new_message ON public.messages;

CREATE TRIGGER trg_notify_new_message
AFTER INSERT ON public.messages
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_message_notification();

-- D. Notify counterparty on hiring offers and employment lifecycle milestones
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
        IF EXISTS (
            SELECT 1
            FROM public.user_blocks ub
            WHERE (ub.blocker_id = NEW.worker_id AND ub.blocked_user_id = NEW.recruiter_id)
               OR (ub.blocker_id = NEW.recruiter_id AND ub.blocked_user_id = NEW.worker_id)
        ) THEN
            RETURN NEW;
        END IF;

        SELECT j.title
        INTO v_job_title
        FROM public.jobs j
        WHERE j.id = NEW.job_id;

        IF NEW.employment_status = 'OFFERED' THEN
            v_target_user_id := NEW.worker_id;
            v_notif_type := 'HIRING_OFFER_RECEIVED';
            v_title := 'Hiring offer received';
            v_message := 'You received a hiring offer for "' || LEFT(COALESCE(v_job_title, 'a job'), 120) || '".';
        ELSIF NEW.employment_status = 'CONFIRMED' THEN
            v_target_user_id := NEW.recruiter_id;
            v_notif_type := 'HIRING_OFFER_CONFIRMED';
            v_title := 'Hiring offer confirmed';
            v_message := 'An applicant confirmed your hiring offer for "' || LEFT(COALESCE(v_job_title, 'your job'), 120) || '".';
        ELSIF NEW.employment_status = 'JOINED' THEN
            v_target_user_id := CASE WHEN auth.uid() = NEW.recruiter_id THEN NEW.worker_id ELSE NEW.recruiter_id END;
            v_notif_type := 'EMPLOYMENT_JOINED';
            v_title := 'Employment started';
            v_message := 'Employment status updated to JOINED for "' || LEFT(COALESCE(v_job_title, 'this role'), 120) || '".';
        ELSIF NEW.employment_status = 'COMPLETED' THEN
            v_target_user_id := CASE WHEN auth.uid() = NEW.recruiter_id THEN NEW.worker_id ELSE NEW.recruiter_id END;
            v_notif_type := 'EMPLOYMENT_COMPLETED';
            v_title := 'Employment completed';
            v_message := 'Employment for "' || LEFT(COALESCE(v_job_title, 'this role'), 120) || '" was marked COMPLETED.';
        ELSIF NEW.employment_status = 'CANCELLED' THEN
            v_target_user_id := CASE WHEN auth.uid() = NEW.worker_id THEN NEW.recruiter_id ELSE NEW.worker_id END;
            v_notif_type := 'EMPLOYMENT_CANCELLED';
            v_title := 'Hiring offer cancelled';
            v_message := 'The unjoined offer for "' || LEFT(COALESCE(v_job_title, 'this role'), 120) || '" was cancelled.';
        END IF;

        IF v_target_user_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id,
                notification_type,
                title,
                message,
                related_job_id
            ) VALUES (
                v_target_user_id,
                v_notif_type,
                v_title,
                v_message,
                NEW.job_id
            );
        END IF;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_employment_lifecycle_notification()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_notify_employment_lifecycle ON public.employment_records;

CREATE TRIGGER trg_notify_employment_lifecycle
AFTER INSERT OR UPDATE OF employment_status ON public.employment_records
FOR EACH ROW
EXECUTE FUNCTION public.handle_employment_lifecycle_notification();

-- ----------------------------------------------------------------------------
-- 6. SUPABASE REALTIME PUBLICATION FOR public.notifications
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
        END IF;
    END IF;
END;
$$;

COMMIT;

-- ============================================================================
-- ROLLBACK PROCEDURE (Run manually in staging/production only if reverting 019)
-- ============================================================================
-- BEGIN;
--   DO $$
--   BEGIN
--     IF EXISTS (
--       SELECT 1 FROM pg_publication_tables
--       WHERE pubname = 'supabase_realtime'
--         AND schemaname = 'public'
--         AND tablename = 'notifications'
--     ) THEN
--       ALTER PUBLICATION supabase_realtime DROP TABLE public.notifications;
--     END IF;
--   END;
--   $$;
--
--   DROP TRIGGER IF EXISTS trg_notify_employment_lifecycle ON public.employment_records;
--   DROP FUNCTION IF EXISTS public.handle_employment_lifecycle_notification();
--   DROP TRIGGER IF EXISTS trg_notify_new_message ON public.messages;
--   DROP FUNCTION IF EXISTS public.handle_new_message_notification();
--   DROP TRIGGER IF EXISTS trg_notify_interview_event ON public.interviews;
--   DROP FUNCTION IF EXISTS public.handle_interview_notification();
--   DROP TRIGGER IF EXISTS trg_notify_application_submitted ON public.applications;
--   DROP FUNCTION IF EXISTS public.handle_application_submitted_notification();
--   DROP TRIGGER IF EXISTS trg_notify_job_published ON public.jobs;
--   DROP FUNCTION IF EXISTS public.handle_job_published_notifications();
--   DROP FUNCTION IF EXISTS public.notify_matching_workers_for_job(UUID);
--   DROP FUNCTION IF EXISTS public._dispatch_matching_job_notifications_internal(UUID);
--
--   DROP TRIGGER IF EXISTS trg_filter_notifications_by_preferences ON public.notifications;
--   DROP FUNCTION IF EXISTS public.filter_notifications_by_preferences();
--   DROP FUNCTION IF EXISTS public.is_notification_enabled_for_user(UUID, TEXT);
--   DROP TRIGGER IF EXISTS trg_protect_notifications_immutability ON public.notifications;
--   DROP FUNCTION IF EXISTS public.protect_notifications_immutability();
--   GRANT INSERT, DELETE ON TABLE public.notifications TO authenticated;
--   DROP INDEX IF EXISTS public.uq_notifications_job_match_once;
--
--   ALTER TABLE public.notification_preferences
--   DROP COLUMN IF EXISTS trust_safety_enabled,
--   DROP COLUMN IF EXISTS hiring_updates_enabled,
--   DROP COLUMN IF EXISTS interview_updates_enabled;
-- COMMIT;
