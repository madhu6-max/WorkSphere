-- ============================================================================
-- WORKSPHERE
-- Migration 016: Resume Storage Bucket & Security Policies
--
-- Configures private Supabase Storage for worker resumes:
--   1. Private bucket: `resumes` (public = FALSE)
--   2. Maximum file size: 5 MB (5242880 bytes)
--   3. Allowed MIME types: PDF, DOC, DOCX only
--   4. Required object path: {authenticated_user_uuid}/{unique_filename}
--   5. Worker RLS: upload, view, and delete only own files
--   6. Recruiter RLS: view resume files only when linked via an active
--      (non-WITHDRAWN) application to a job owned by that recruiter
--
-- Idempotent: safe to rerun. Does not alter public tables or public policies.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. PRIVATE RESUMES BUCKET
-- Ensures the `resumes` bucket exists, remains private (public = FALSE),
-- enforces a 5 MB max file size, and restricts uploads to PDF, DOC, and DOCX.
-- ============================================================================

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'resumes',
    'resumes',
    FALSE,
    5242880,
    ARRAY[
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ============================================================================
-- 2. STORAGE OBJECT POLICIES (bucket_id = 'resumes')
-- ============================================================================

-- Policy 1: Workers can upload (INSERT) only into their own top-level folder
-- using the exact path structure: {authenticated_user_uuid}/{unique_filename}.
-- Rejects nested subfolders and empty filenames.
DROP POLICY IF EXISTS "Workers can upload own resume files" ON storage.objects;

CREATE POLICY "Workers can upload own resume files"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'resumes'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND length(split_part(name, '/', 2)) > 0
);

-- Policy 2: Workers can view/download (SELECT) only their own resume files
-- stored under {authenticated_user_uuid}/{unique_filename}.
DROP POLICY IF EXISTS "Workers can view own resume files" ON storage.objects;

CREATE POLICY "Workers can view own resume files"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'resumes'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND length(split_part(name, '/', 2)) > 0
);

-- Policy 3: Workers can delete (DELETE) only their own resume files
-- stored under {authenticated_user_uuid}/{unique_filename}.
DROP POLICY IF EXISTS "Workers can delete own resume files" ON storage.objects;

CREATE POLICY "Workers can delete own resume files"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'resumes'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND array_length(storage.foldername(name), 1) = 1
    AND length(split_part(name, '/', 2)) > 0
);

-- Policy 4: Recruiters can view/download (SELECT) a resume file only when:
--   - The storage object path matches a record in public.resumes (storage_path),
--   - An application references that resume via applications.resume_id,
--   - The application belongs to a job owned by the authenticated recruiter, and
--   - The application status is not 'WITHDRAWN'.
-- Also verifies path ownership against the resume's worker_id for defense in depth.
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
    )
);

COMMIT;
