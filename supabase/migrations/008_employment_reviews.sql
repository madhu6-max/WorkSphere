
-- WORKSPHERE
-- Part 4E: Employment Reviews and Ratings

-- 1. Secure review submission function.
-- Only the worker and recruiter involved in the employment
-- can review each other after joining or completion.

CREATE OR REPLACE FUNCTION public.submit_employment_review(
    p_employment_id UUID,
    p_rating SMALLINT,
    p_comment TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_worker_id UUID;
    v_recruiter_id UUID;
    v_status TEXT;
    v_reviewee_id UUID;
    v_review_id UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
        RAISE EXCEPTION 'Rating must be between 1 and 5';
    END IF;

    SELECT
        worker_id,
        recruiter_id,
        employment_status
    INTO
        v_worker_id,
        v_recruiter_id,
        v_status
    FROM public.employment_records
    WHERE id = p_employment_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employment record not found';
    END IF;

    IF v_status NOT IN ('JOINED', 'COMPLETED') THEN
        RAISE EXCEPTION 'Only JOINED or COMPLETED employment can be reviewed';
    END IF;

    IF v_user_id = v_worker_id THEN
        v_reviewee_id := v_recruiter_id;
    ELSIF v_user_id = v_recruiter_id THEN
        v_reviewee_id := v_worker_id;
    ELSE
        RAISE EXCEPTION 'You are not part of this employment';
    END IF;

    INSERT INTO public.reviews (
        employment_record_id,
        reviewer_id,
        reviewee_id,
        rating,
        comment
    )
    VALUES (
        p_employment_id,
        v_user_id,
        v_reviewee_id,
        p_rating,
        p_comment
    )
    RETURNING id INTO v_review_id;

    RETURN v_review_id;
END;
$$;


-- 2. Protect reviews against unauthorized changes.
-- Reviews cannot be edited or deleted after submission.

CREATE OR REPLACE FUNCTION public.protect_employment_reviews()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF auth.uid() IS NULL THEN
            RAISE EXCEPTION 'Authentication required';
        END IF;

        IF NEW.reviewer_id <> auth.uid() THEN
            RAISE EXCEPTION 'Reviewer must be the authenticated user';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.employment_records er
            WHERE er.id = NEW.employment_record_id
              AND er.employment_status IN ('JOINED', 'COMPLETED')
              AND (
                  (er.worker_id = NEW.reviewer_id
                   AND er.recruiter_id = NEW.reviewee_id)
                  OR
                  (er.recruiter_id = NEW.reviewer_id
                   AND er.worker_id = NEW.reviewee_id)
              )
        ) THEN
            RAISE EXCEPTION 'Invalid employment review';
        END IF;

        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Employment reviews cannot be edited or deleted';
END;
$$;


-- 3. Attach protection trigger.

DROP TRIGGER IF EXISTS protect_employment_reviews
ON public.reviews;

CREATE TRIGGER protect_employment_reviews
BEFORE INSERT OR UPDATE OR DELETE
ON public.reviews
FOR EACH ROW
EXECUTE FUNCTION public.protect_employment_reviews();


-- 4. Restrict RPC permissions.

REVOKE ALL ON FUNCTION
public.submit_employment_review(UUID, SMALLINT, TEXT)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
public.submit_employment_review(UUID, SMALLINT, TEXT)
TO authenticated;
