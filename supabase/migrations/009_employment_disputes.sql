
-- WORKSPHERE
-- Part 4F: Employment Disputes and Resolution

-- 1. Create employment disputes table.

CREATE TABLE IF NOT EXISTS public.employment_disputes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    employment_record_id UUID NOT NULL
        REFERENCES public.employment_records(id)
        ON DELETE RESTRICT,

    reporter_id UUID NOT NULL
        REFERENCES auth.users(id),

    reported_user_id UUID NOT NULL
        REFERENCES auth.users(id),

    category TEXT NOT NULL,

    title TEXT NOT NULL,

    description TEXT NOT NULL,

    evidence_paths TEXT[] NOT NULL DEFAULT '{}',

    status TEXT NOT NULL DEFAULT 'OPEN',

    admin_notes TEXT,

    resolution TEXT,

    resolved_by UUID REFERENCES auth.users(id),

    resolved_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT employment_disputes_different_users
        CHECK (reporter_id <> reported_user_id),

    CONSTRAINT employment_disputes_category_check
        CHECK (category IN (
            'UNPAID_WAGES',
            'FALSE_JOB_DESCRIPTION',
            'WORKPLACE_MISCONDUCT',
            'CONTRACT_VIOLATION',
            'UNFAIR_CANCELLATION',
            'SAFETY_CONCERN',
            'OTHER'
        )),

    CONSTRAINT employment_disputes_status_check
        CHECK (status IN (
            'OPEN',
            'UNDER_REVIEW',
            'WAITING_FOR_RESPONSE',
            'RESOLVED',
            'REJECTED',
            'ESCALATED',
            'WITHDRAWN'
        ))
);


-- 2. Enable Row Level Security.

ALTER TABLE public.employment_disputes
ENABLE ROW LEVEL SECURITY;


-- 3. Allow participants to view their own disputes.

CREATE POLICY "Participants can view their employment disputes"
ON public.employment_disputes
FOR SELECT
TO authenticated
USING (
    reporter_id = (SELECT auth.uid())
    OR reported_user_id = (SELECT auth.uid())
    OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid())
          AND ur.role = 'ADMIN'
    )
);


-- 4. Allow only actual employment participants
-- to submit a dispute against the other participant.

CREATE POLICY "Employment participants can submit disputes"
ON public.employment_disputes
FOR INSERT
TO authenticated
WITH CHECK (
    reporter_id = (SELECT auth.uid())
    AND status = 'OPEN'
    AND admin_notes IS NULL
    AND resolution IS NULL
    AND resolved_by IS NULL
    AND resolved_at IS NULL
    AND EXISTS (
        SELECT 1
        FROM public.employment_records er
        WHERE er.id = employment_record_id
          AND (
              (
                  er.worker_id = (SELECT auth.uid())
                  AND er.recruiter_id = reported_user_id
              )
              OR
              (
                  er.recruiter_id = (SELECT auth.uid())
                  AND er.worker_id = reported_user_id
              )
          )
          AND er.employment_status IN (
              'CONFIRMED',
              'JOINED',
              'COMPLETED',
              'CANCELLED'
          )
    )
);


-- 5. Restrict direct table permissions.

REVOKE ALL PRIVILEGES
ON TABLE public.employment_disputes
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT
ON TABLE public.employment_disputes
TO authenticated;


-- 6. Admin-only dispute resolution function.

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
    v_result UUID;
BEGIN
    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = v_admin_id
          AND ur.role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;

    IF p_new_status NOT IN (
        'UNDER_REVIEW',
        'WAITING_FOR_RESPONSE',
        'RESOLVED',
        'REJECTED',
        'ESCALATED'
    ) THEN
        RAISE EXCEPTION 'Invalid dispute status';
    END IF;

    IF p_new_status IN ('RESOLVED', 'REJECTED')
       AND NULLIF(TRIM(p_resolution), '') IS NULL THEN
        RAISE EXCEPTION 'A resolution explanation is required';
    END IF;

    UPDATE public.employment_disputes
    SET
        status = p_new_status,
        admin_notes = p_admin_notes,
        resolution = p_resolution,
        resolved_by = CASE
            WHEN p_new_status IN ('RESOLVED', 'REJECTED')
            THEN v_admin_id
            ELSE NULL
        END,
        resolved_at = CASE
            WHEN p_new_status IN ('RESOLVED', 'REJECTED')
            THEN NOW()
            ELSE NULL
        END,
        updated_at = NOW()
    WHERE id = p_dispute_id
      AND status NOT IN ('RESOLVED', 'REJECTED', 'WITHDRAWN')
    RETURNING id INTO v_result;

    IF v_result IS NULL THEN
        RAISE EXCEPTION 'Dispute not found or already closed';
    END IF;

    RETURN v_result;
END;
$$;


-- 7. Restrict admin function execution.

REVOKE ALL ON FUNCTION
public.resolve_employment_dispute(UUID, TEXT, TEXT, TEXT)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
public.resolve_employment_dispute(UUID, TEXT, TEXT, TEXT)
TO authenticated;


-- 8. Indexes for efficient dispute searches.

CREATE INDEX IF NOT EXISTS
idx_employment_disputes_reporter
ON public.employment_disputes(reporter_id);

CREATE INDEX IF NOT EXISTS
idx_employment_disputes_reported_user
ON public.employment_disputes(reported_user_id);

CREATE INDEX IF NOT EXISTS
idx_employment_disputes_status
ON public.employment_disputes(status);

CREATE INDEX IF NOT EXISTS
idx_employment_disputes_employment
ON public.employment_disputes(employment_record_id);
