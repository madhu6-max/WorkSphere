-- ============================================================================
-- Migration 020: Storage Integration & Trust/Safety Database Integration
-- Depends on: Migrations 001-019 (specifically 001, 003, 004, 009, 016, 017, 018)
--
-- Purpose:
--   1. Create and secure the private `verification-documents` Storage bucket
--      (public = FALSE, max 5 MB, PDF/JPG/PNG/WEBP) with strict RLS:
--        - Users upload only under {auth.uid()}/{pending_record_id}/{filename}
--          and cannot overwrite, replace, or delete submitted evidence
--        - Users read own documents only while PENDING or active/unexpired VERIFIED
--        - Authorized ADMIN users read verification documents for review/audit
--   2. Extend public.verification_records with nullable document metadata
--      columns while preserving admin/service-role write exclusivity.
--   3. Create and secure the `avatars` Storage bucket (max 2 MB, JPG/PNG/WEBP)
--      with owner-only INSERT/UPDATE/DELETE under {auth.uid()}/{filename},
--      keeping `resumes` and `verification-documents` completely private.
--   4. Add avatar_url scheme/cross-bucket guard on public.profiles so avatar
--      URLs cannot reference private buckets or unsafe URI schemes.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTEND public.verification_records METADATA & HARDEN WRITE INTEGRITY
-- ----------------------------------------------------------------------------
ALTER TABLE public.verification_records
ADD COLUMN IF NOT EXISTS document_path TEXT,
ADD COLUMN IF NOT EXISTS document_name TEXT,
ADD COLUMN IF NOT EXISTS document_mime_type TEXT,
ADD COLUMN IF NOT EXISTS document_size BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.verification_records'::regclass
          AND conname = 'chk_verification_records_document_size'
    ) THEN
        ALTER TABLE public.verification_records
        ADD CONSTRAINT chk_verification_records_document_size
        CHECK (document_size IS NULL OR (document_size > 0 AND document_size <= 5242880));
    END IF;
END;
$$;

-- Reinforce table grants (003 exposes SELECT-only RLS for users; direct
-- INSERT/UPDATE/DELETE from anon/authenticated remains prohibited).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.verification_records FROM anon, authenticated;

-- Allow authorized ADMIN users to view other users' verification_records
-- metadata so Admin Console moderation and verification-document Storage RLS
-- can verify record linkage without service-role bypass or self-review.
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

-- Prevent document_path tampering after a verification record leaves PENDING status.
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

ALTER FUNCTION public.protect_verification_record_integrity()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_protect_verification_record_integrity ON public.verification_records;

CREATE TRIGGER trg_protect_verification_record_integrity
BEFORE UPDATE ON public.verification_records
FOR EACH ROW
EXECUTE FUNCTION public.protect_verification_record_integrity();

-- ----------------------------------------------------------------------------
-- 2. PRIVATE STORAGE BUCKET: verification-documents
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
    5242880,
    ARRAY[
        'application/pdf',
        'image/jpeg',
        'image/png',
        'image/webp'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Policy 1: Users may upload (INSERT) only into their own PENDING verification record
-- path: {authenticated_user_uuid}/{verification_record_uuid}/{unique_filename},
-- and only when no document has already been attached to that record.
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

-- Policy 2: Users can view/download (SELECT) their own attached verification doc
-- only while the record is PENDING or actively VERIFIED (not EXPIRED or REJECTED).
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
              OR (
                  vr.verification_status = 'VERIFIED'
                  AND (vr.expires_at IS NULL OR vr.expires_at > NOW())
              )
          )
    )
);

-- Policy 3: Authorized platform administrators can view (SELECT) verification
-- documents linked to another user's verification_records for moderation review.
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
          AND vr.document_path = storage.objects.name
          AND vr.user_id <> (SELECT auth.uid())
    )
);

-- Intentionally NO UPDATE or DELETE policies for authenticated/anon on
-- verification-documents: users cannot alter, replace, or delete submitted proof.

-- ----------------------------------------------------------------------------
-- 2B. HARDEN RESUME ACCESS POLICIES WITH MUTUAL BLOCK ENFORCEMENT (002 & 016)
-- ----------------------------------------------------------------------------
-- Preserves 016 intact while ensuring recruiters cannot view resume metadata or
-- download resume files when a mutual block exists with the applicant.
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

-- ----------------------------------------------------------------------------
-- 3. AVATAR STORAGE BUCKET: avatars (Dedicated Profile Photos Only)
-- ----------------------------------------------------------------------------
-- Isolated from private `resumes` and `verification-documents` buckets.
-- Only {auth.uid()}/{unique_filename} writes/updates/deletes are permitted for
-- image/jpeg, image/png, image/webp up to 2 MB.
INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'avatars',
    'avatars',
    TRUE,
    2097152,
    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = TRUE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public can view profile avatars" ON storage.objects;

CREATE POLICY "Public can view profile avatars"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (
    bucket_id = 'avatars'
    AND array_length(storage.foldername(name), 1) = 1
    AND length(split_part(name, '/', 2)) > 0
);

DROP POLICY IF EXISTS "Users can upload own avatar" ON storage.objects;

CREATE POLICY "Users can upload own avatar"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND length(split_part(name, '/', 2)) > 0
);

DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;

CREATE POLICY "Users can update own avatar"
ON storage.objects FOR UPDATE
TO authenticated
USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
)
WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND length(split_part(name, '/', 2)) > 0
);

DROP POLICY IF EXISTS "Users can delete own avatar" ON storage.objects;

CREATE POLICY "Users can delete own avatar"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
);

-- Guard public.profiles.avatar_url against unsafe schemes and private-bucket paths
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
                RAISE EXCEPTION 'avatar_url must use http:// or https://'
                    USING ERRCODE = '22023';
            END IF;
            IF NEW.avatar_url ~* '/storage/v1/(?:object|render/image)/(?:public|sign|authenticated)/(?:resumes|verification-documents)/' THEN
                RAISE EXCEPTION 'avatar_url cannot reference private storage buckets'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_profile_avatar_url()
OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_validate_profile_avatar_url ON public.profiles;

CREATE TRIGGER trg_validate_profile_avatar_url
BEFORE INSERT OR UPDATE OF avatar_url ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.validate_profile_avatar_url();

COMMIT;

-- ============================================================================
-- ROLLBACK PROCEDURE (Run manually in staging/production only if reverting 020)
-- ============================================================================
-- BEGIN;
--   DROP TRIGGER IF EXISTS trg_validate_profile_avatar_url ON public.profiles;
--   DROP FUNCTION IF EXISTS public.validate_profile_avatar_url();
--
--   DROP POLICY IF EXISTS "Users can delete own avatar" ON storage.objects;
--   DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;
--   DROP POLICY IF EXISTS "Users can upload own avatar" ON storage.objects;
--   DROP POLICY IF EXISTS "Public can view profile avatars" ON storage.objects;
--
--   DROP POLICY IF EXISTS "Admins can review verification documents" ON storage.objects;
--   DROP POLICY IF EXISTS "Users can view own active verification documents" ON storage.objects;
--   DROP POLICY IF EXISTS "Users can upload verification docs for own pending records" ON storage.objects;
--
--   DROP POLICY IF EXISTS "Admins can view verification records" ON public.verification_records;
--
--   -- Restore original 002 / 016 resume policies without mutual-block clause
--   DROP POLICY IF EXISTS "Recruiters can view resumes shared through applications" ON public.resumes;
--   CREATE POLICY "Recruiters can view resumes shared through applications"
--   ON public.resumes FOR SELECT TO authenticated
--   USING (
--     EXISTS (
--       SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id = a.job_id
--       WHERE a.resume_id = resumes.id AND j.recruiter_id = (SELECT auth.uid()) AND a.status <> 'WITHDRAWN'
--     )
--   );
--
--   DROP POLICY IF EXISTS "Recruiters can view resume files shared through applications" ON storage.objects;
--   CREATE POLICY "Recruiters can view resume files shared through applications"
--   ON storage.objects FOR SELECT TO authenticated
--   USING (
--     bucket_id = 'resumes' AND array_length(storage.foldername(name), 1) = 1 AND length(split_part(name, '/', 2)) > 0
--     AND EXISTS (
--       SELECT 1 FROM public.resumes r JOIN public.applications a ON a.resume_id = r.id JOIN public.jobs j ON j.id = a.job_id
--       WHERE r.storage_path = storage.objects.name AND r.worker_id = a.worker_id
--         AND (storage.foldername(storage.objects.name))[1] = r.worker_id::text
--         AND j.recruiter_id = (SELECT auth.uid()) AND a.status <> 'WITHDRAWN'
--     )
--   );
--
--   DROP TRIGGER IF EXISTS trg_protect_verification_record_integrity ON public.verification_records;
--   DROP FUNCTION IF EXISTS public.protect_verification_record_integrity();
--   ALTER TABLE public.verification_records DROP CONSTRAINT IF EXISTS chk_verification_records_document_size;
--   ALTER TABLE public.verification_records
--     DROP COLUMN IF EXISTS document_size,
--     DROP COLUMN IF EXISTS document_mime_type,
--     DROP COLUMN IF EXISTS document_name,
--     DROP COLUMN IF EXISTS document_path;
-- COMMIT;
