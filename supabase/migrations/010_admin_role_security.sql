
-- WORKSPHERE
-- Migration 010: Admin Role Security
-- Restrict direct client access to user_roles.

BEGIN;

-- Remove unnecessary privileges from public client roles.
REVOKE ALL PRIVILEGES
ON TABLE public.user_roles
FROM PUBLIC, anon, authenticated;

-- Allow authenticated users to read their own roles
-- and insert only roles permitted by the existing RLS policy.
GRANT SELECT, INSERT
ON TABLE public.user_roles
TO authenticated;

COMMIT;
