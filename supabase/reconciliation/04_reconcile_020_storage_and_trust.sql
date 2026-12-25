-- ============================================================================
-- WORKSPHERE: STAGE 4 — RECONCILE MIGRATION 020 (STORAGE & VERIFICATION)
-- Depends on: Stage 1 (public.is_users_blocked(uuid, uuid)) & Migrations 001–016
-- Note: Configures baseline private `verification-documents` (5 MB, docs/images)
--       and `avatars` (public, 2 MB). Level 3 video expansion stays in Stage 6 (022).
-- ============================================================================

BEGIN;

-- 1. Extend verification_records & enforce integrity
ALTER TABLE public.verification_records
ADD COLUMN IF NOT EXISTS document_path TEXT,
ADD COLUMN IF NOT EXISTS document_name TEXT,
ADD COLUMN IF NOT EXISTS document_mime_type TEXT,
ADD COLUMN IF NOT EXISTS document_size BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.verification_records'::regclass
          AND conname = 'chk_verification_records_document_size'
    ) THEN
        ALTER TABLE public.verification_records
        ADD CONSTRAINT chk_verification_records_document_size
        CHECK (document_size IS NULL OR (document_size > 0 AND document_size <= 5242880));
    END IF;
END $$;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.verification_records FROM anon, authenticated;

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

ALTER FUNCTION public.protect_verification_record_integrity() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_protect_verification_record_integrity ON public.verification_records;

CREATE TRIGGER trg_protect_verification_record_integrity
BEFORE UPDATE ON public.verification_records
FOR EACH ROW
EXECUTE FUNCTION public.protect_verification_record_integrity();

-- 2. Private storage bucket: verification-documents
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'verification-documents',
    'verification-documents',
    FALSE,
    5242880,
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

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
              OR (vr.verification_status = 'VERIFIED' AND (vr.expires_at IS NULL OR vr.expires_at > NOW()))
          )
    )
);

DROP POLICY IF EXISTS "Admins can review verification documents" ON storage.objects;

CREATE POLICY "Admins can review verification documents"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'verification-documents'
    AND array_length(storage.foldername(name), 1) = 2
    AND length(split_part(name, '/', 3)) > 0
    AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = (SELECT auth.uid()) AND ur.role = 'ADMIN'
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

-- 3. Harden resume access policies with mutual blocking (preserves 016 intact)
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

-- 4. Avatars bucket & avatar_url validation trigger
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'avatars',
    'avatars',
    TRUE,
    2097152,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = TRUE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public can view profile avatars" ON storage.objects;
CREATE POLICY "Public can view profile avatars"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'avatars' AND array_length(storage.foldername(name), 1) = 1 AND length(split_part(name, '/', 2)) > 0);

DROP POLICY IF EXISTS "Users can upload own avatar" ON storage.objects;
CREATE POLICY "Users can upload own avatar"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1 AND length(split_part(name, '/', 2)) > 0);

DROP POLICY IF EXISTS "Users can update own avatar" ON storage.objects;
CREATE POLICY "Users can update own avatar"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1)
WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1 AND length(split_part(name, '/', 2)) > 0);

DROP POLICY IF EXISTS "Users can delete own avatar" ON storage.objects;
CREATE POLICY "Users can delete own avatar"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text AND array_length(storage.foldername(name), 1) = 1);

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
                RAISE EXCEPTION 'avatar_url must use http:// or https://' USING ERRCODE = '22023';
            END IF;
            IF NEW.avatar_url ~* '/storage/v1/(?:object|render/image)/(?:public|sign|authenticated)/(?:resumes|verification-documents)/' THEN
                RAISE EXCEPTION 'avatar_url cannot reference private storage buckets' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_profile_avatar_url() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_validate_profile_avatar_url ON public.profiles;

CREATE TRIGGER trg_validate_profile_avatar_url
BEFORE INSERT OR UPDATE OF avatar_url ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.validate_profile_avatar_url();

COMMIT;
