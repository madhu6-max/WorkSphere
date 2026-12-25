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

BEGIN;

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

COMMIT;
