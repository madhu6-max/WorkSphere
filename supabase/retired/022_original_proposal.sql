-- ============================================================================
-- WORKSPHERE
-- Proposed Migration 022: Three-Level Recruiter Verification & Job Gating
-- Depends on: Migrations 001–021 (reuses recruiter_profiles, verification_records,
--             jobs, user_roles, and private `verification-documents` bucket)
--
-- Status: PROPOSED / UNEXECUTED locally for security & schema review.
-- Does NOT modify migrations 001–021 and does NOT create redundant tables.
--
-- Summary of Database Changes:
--   1. Extend `public.verification_records` with nullable level-tracking columns:
--        - `verification_level` (SMALLINT CHECK IN (1, 2, 3))
--        - `submission_payload` (JSONB with guard forbidding raw Aadhaar/PAN digits)
--        - `admin_notes` (TEXT)
--        - `rejection_reason` (TEXT)
--        - `reviewed_at` (TIMESTAMPTZ)
--        - `evidence_files` (JSONB array of private storage file descriptors)
--        - `reverification_due_at` (TIMESTAMPTZ)
--   2. Update private Storage bucket `verification-documents` (still public = FALSE)
--      to support Level 3 walkthrough video MIME types (`video/mp4`, `video/webm`)
--      and 15 MB max file limit while tightening multi-evidence Level 3 RLS.
--   3. Create `public.is_recruiter_fully_verified(UUID)` checking:
--        - `recruiter_profiles.verification_status = 'VERIFIED'`
--        - Active, unexpired `VERIFIED` records for ALL 3 levels:
--            * RECRUITER_LEVEL_1_IDENTITY
--            * RECRUITER_LEVEL_2_COMPANY
--            * RECRUITER_LEVEL_3_PHYSICAL
--   4. Enforce verification gating directly on `public.jobs` INSERT and PUBLISH
--      transitions via RLS policies + BEFORE INSERT/UPDATE trigger so direct
--      Supabase REST requests cannot bypass backend or frontend verification gates.
-- ============================================================================

BEGIN;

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

    IF OLD.verification_status IN ('VERIFIED', 'REJECTED', 'EXPIRED')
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
    15728640, -- 15 MB (supports 5 MB PDFs/photos + short Level 3 walkthrough videos)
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
              vr.document_path IS NULL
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

    SELECT EXISTS (
        SELECT 1 FROM public.verification_records vr
        WHERE vr.user_id = p_user_id
          AND vr.verification_type = 'RECRUITER_LEVEL_1_IDENTITY'
          AND vr.verification_status = 'VERIFIED'
          AND (vr.expires_at IS NULL OR vr.expires_at > NOW())
    ) INTO v_has_l1;

    SELECT EXISTS (
        SELECT 1 FROM public.verification_records vr
        WHERE vr.user_id = p_user_id
          AND vr.verification_type = 'RECRUITER_LEVEL_2_COMPANY'
          AND vr.verification_status = 'VERIFIED'
          AND (vr.expires_at IS NULL OR vr.expires_at > NOW())
    ) INTO v_has_l2;

    SELECT EXISTS (
        SELECT 1 FROM public.verification_records vr
        WHERE vr.user_id = p_user_id
          AND vr.verification_type = 'RECRUITER_LEVEL_3_PHYSICAL'
          AND vr.verification_status = 'VERIFIED'
          AND (vr.expires_at IS NULL OR vr.expires_at > NOW())
    ) INTO v_has_l3;

    RETURN v_has_l1 AND v_has_l2 AND v_has_l3;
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

        IF NOT v_is_verified THEN
            RAISE EXCEPTION
                'All three recruiter verification levels must be approved before creating or publishing jobs.'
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
                    'Recruiter verification must be complete and unexpired across all three levels before publishing jobs.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        IF NEW.status = 'PUBLISHED'
           AND v_jwt_role = 'authenticated'
           AND v_uid IS NOT NULL
           AND v_uid = NEW.recruiter_id
           AND NOT v_is_verified THEN
            RAISE EXCEPTION
                'Recruiter verification must remain active across all three levels to publish or keep editing live openings.'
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
    AND public.is_recruiter_fully_verified((SELECT auth.uid()))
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

COMMIT;

-- ============================================================================
-- ROLLBACK REFERENCE (Manual review before use — restores pre-022 behavior)
-- ============================================================================
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_enforce_recruiter_verification_on_jobs ON public.jobs;
-- DROP FUNCTION IF EXISTS public.enforce_recruiter_verification_on_jobs();
-- DROP FUNCTION IF EXISTS public.is_recruiter_fully_verified(UUID);
-- DROP FUNCTION IF EXISTS public._is_recruiter_fully_verified_internal(UUID);
--
-- DROP POLICY IF EXISTS "Recruiters can create their own jobs" ON public.jobs;
-- CREATE POLICY "Recruiters can create their own jobs"
-- ON public.jobs FOR INSERT TO authenticated
-- WITH CHECK (
--     recruiter_id = (SELECT auth.uid())
--     AND EXISTS (SELECT 1 FROM public.recruiter_profiles rp WHERE rp.user_id = (SELECT auth.uid()))
-- );
-- DROP POLICY IF EXISTS "Recruiters can update their own jobs" ON public.jobs;
-- CREATE POLICY "Recruiters can update their own jobs"
-- ON public.jobs FOR UPDATE TO authenticated
-- USING (recruiter_id = (SELECT auth.uid()))
-- WITH CHECK (recruiter_id = (SELECT auth.uid()));
--
-- -- Restore original 002 / 003 / 021 child job table policies
-- -- Restore 020 protect_verification_record_integrity(), bucket (5 MB, no video MIME),
-- -- and 020 verification-documents storage policies, then drop additive columns & constraints:
-- -- ALTER TABLE public.verification_records
-- --   DROP CONSTRAINT IF EXISTS chk_verification_records_l1_provider_mode,
-- --   DROP CONSTRAINT IF EXISTS chk_verification_records_no_raw_kyc_pii,
-- --   DROP CONSTRAINT IF EXISTS chk_verification_records_evidence_array,
-- --   DROP CONSTRAINT IF EXISTS chk_verification_records_level,
-- --   DROP COLUMN IF EXISTS reverification_due_at,
-- --   DROP COLUMN IF EXISTS evidence_files,
-- --   DROP COLUMN IF EXISTS reviewed_at,
-- --   DROP COLUMN IF EXISTS rejection_reason,
-- --   DROP COLUMN IF EXISTS admin_notes,
-- --   DROP COLUMN IF EXISTS submission_payload,
-- --   DROP COLUMN IF EXISTS verification_level;
-- COMMIT;
