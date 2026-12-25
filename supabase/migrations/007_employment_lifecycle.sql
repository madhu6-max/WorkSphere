
-- WORKSPHERE
-- Part 4D: Employment Joining and Completion Lifecycle

-- 1. Add separate joining and completion confirmations.
-- Existing worker_confirmed and recruiter_confirmed
-- remain dedicated to the hiring-offer process.

ALTER TABLE public.employment_records
ADD COLUMN IF NOT EXISTS worker_joining_confirmed BOOLEAN
NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS recruiter_joining_confirmed BOOLEAN
NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS worker_completion_confirmed BOOLEAN
NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS recruiter_completion_confirmed BOOLEAN
NOT NULL DEFAULT FALSE;


-- 2. Worker or recruiter confirms employment joining.

CREATE OR REPLACE FUNCTION public.confirm_employment_joining(
    p_employment_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_worker_id UUID;
    v_recruiter_id UUID;
    v_status TEXT;
    v_worker_confirmed BOOLEAN;
    v_recruiter_confirmed BOOLEAN;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT worker_id, recruiter_id, employment_status
    INTO v_worker_id, v_recruiter_id, v_status
    FROM public.employment_records
    WHERE id = p_employment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employment record not found';
    END IF;

    IF v_user_id NOT IN (v_worker_id, v_recruiter_id) THEN
        RAISE EXCEPTION 'You are not authorized';
    END IF;

    IF v_status = 'JOINED' THEN
        RETURN 'Employment is already JOINED';
    END IF;

    IF v_status <> 'CONFIRMED' THEN
        RAISE EXCEPTION 'Only CONFIRMED employment can be joined';
    END IF;

    UPDATE public.employment_records
    SET
        worker_joining_confirmed =
            CASE WHEN v_user_id = v_worker_id
                 THEN TRUE ELSE worker_joining_confirmed END,
        recruiter_joining_confirmed =
            CASE WHEN v_user_id = v_recruiter_id
                 THEN TRUE ELSE recruiter_joining_confirmed END,
        updated_at = NOW()
    WHERE id = p_employment_id
    RETURNING worker_joining_confirmed,
              recruiter_joining_confirmed
    INTO v_worker_confirmed, v_recruiter_confirmed;

    IF v_worker_confirmed AND v_recruiter_confirmed THEN
        UPDATE public.employment_records
        SET
            employment_status = 'JOINED',
            actual_start_date = COALESCE(actual_start_date, CURRENT_DATE),
            updated_at = NOW()
        WHERE id = p_employment_id;

        UPDATE public.applications
        SET status = 'JOINED',
            updated_at = NOW()
        WHERE id = (
            SELECT application_id
            FROM public.employment_records
            WHERE id = p_employment_id
        );

        RETURN 'Both parties confirmed. Employment is JOINED';
    END IF;

    RETURN 'Joining confirmation saved. Waiting for the other party';
END;
$$;


-- 3. Worker or recruiter confirms employment completion.

CREATE OR REPLACE FUNCTION public.confirm_employment_completion(
    p_employment_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_worker_id UUID;
    v_recruiter_id UUID;
    v_status TEXT;
    v_worker_confirmed BOOLEAN;
    v_recruiter_confirmed BOOLEAN;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT worker_id, recruiter_id, employment_status
    INTO v_worker_id, v_recruiter_id, v_status
    FROM public.employment_records
    WHERE id = p_employment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employment record not found';
    END IF;

    IF v_user_id NOT IN (v_worker_id, v_recruiter_id) THEN
        RAISE EXCEPTION 'You are not authorized';
    END IF;

    IF v_status = 'COMPLETED' THEN
        RETURN 'Employment is already COMPLETED';
    END IF;

    IF v_status <> 'JOINED' THEN
        RAISE EXCEPTION 'Only JOINED employment can be completed';
    END IF;

    UPDATE public.employment_records
    SET
        worker_completion_confirmed =
            CASE WHEN v_user_id = v_worker_id
                 THEN TRUE ELSE worker_completion_confirmed END,
        recruiter_completion_confirmed =
            CASE WHEN v_user_id = v_recruiter_id
                 THEN TRUE ELSE recruiter_completion_confirmed END,
        updated_at = NOW()
    WHERE id = p_employment_id
    RETURNING worker_completion_confirmed,
              recruiter_completion_confirmed
    INTO v_worker_confirmed, v_recruiter_confirmed;

    IF v_worker_confirmed AND v_recruiter_confirmed THEN
        UPDATE public.employment_records
        SET
            employment_status = 'COMPLETED',
            completed_at = COALESCE(completed_at, NOW()),
            updated_at = NOW()
        WHERE id = p_employment_id;

        UPDATE public.applications
        SET status = 'COMPLETED',
            updated_at = NOW()
        WHERE id = (
            SELECT application_id
            FROM public.employment_records
            WHERE id = p_employment_id
        );

        RETURN 'Both parties confirmed. Employment is COMPLETED';
    END IF;

    RETURN 'Completion confirmation saved. Waiting for the other party';
END;
$$;


-- 4. Restrict function execution.

REVOKE ALL ON FUNCTION
public.confirm_employment_joining(UUID)
FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION
public.confirm_employment_completion(UUID)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
public.confirm_employment_joining(UUID)
TO authenticated;

GRANT EXECUTE ON FUNCTION
public.confirm_employment_completion(UUID)
TO authenticated;
