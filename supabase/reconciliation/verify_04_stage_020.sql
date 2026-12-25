-- ============================================================================
-- WORKSPHERE: VERIFY STAGE 4 (Migration 020 Reconciliation)
-- Safe for Supabase Dashboard SQL Editor (read-only assertions inside ROLLBACK).
-- Note: Full synthetic runtime suite lives in supabase/tests/verify_020_storage_and_trust.sql.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_missing_cols INTEGER;
    v_verif_public BOOLEAN;
    v_avatars_public BOOLEAN;
BEGIN
    SELECT 4 - COUNT(*)
    INTO v_missing_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'verification_records'
      AND column_name IN ('document_path', 'document_name', 'document_mime_type', 'document_size');

    IF v_missing_cols <> 0 THEN
        RAISE EXCEPTION 'FAIL [Stage 4]: % 020 columns missing on public.verification_records', v_missing_cols;
    END IF;

    IF to_regprocedure('public.protect_verification_record_integrity()') IS NULL
       OR to_regprocedure('public.validate_profile_avatar_url()') IS NULL THEN
        RAISE EXCEPTION 'FAIL [Stage 4]: Required 020 trigger functions missing';
    END IF;

    SELECT public INTO v_verif_public FROM storage.buckets WHERE id = 'verification-documents';
    IF v_verif_public IS DISTINCT FROM FALSE THEN
        RAISE EXCEPTION 'FAIL [Stage 4]: verification-documents bucket missing or unexpectedly public (%)', v_verif_public;
    END IF;

    SELECT public INTO v_avatars_public FROM storage.buckets WHERE id = 'avatars';
    IF v_avatars_public IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'FAIL [Stage 4]: avatars bucket missing or not public (%)', v_avatars_public;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'verification_records'
          AND policyname = 'Admins can view verification records'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'storage' AND tablename = 'objects'
          AND policyname = 'Admins can review verification documents'
    ) THEN
        RAISE EXCEPTION 'FAIL [Stage 4]: Required admin verification policies missing';
    END IF;
END $$;

ROLLBACK;
