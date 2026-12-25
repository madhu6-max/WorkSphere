-- Fix recursive application INSERT -> resumes SELECT -> applications RLS.
-- Keep resume ownership checks based exclusively on current authenticated identity.
BEGIN;
CREATE OR REPLACE FUNCTION public.owns_application_resume(p_resume_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.resumes r WHERE r.id=p_resume_id AND r.worker_id=auth.uid()
 );
$$;
ALTER FUNCTION public.owns_application_resume(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.owns_application_resume(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owns_application_resume(uuid) TO authenticated;
DROP POLICY IF EXISTS "Workers can apply to published jobs" ON public.applications;
CREATE POLICY "Workers can apply to published jobs"
ON public.applications FOR INSERT TO authenticated
WITH CHECK (
 worker_id=(SELECT auth.uid()) AND status='APPLIED' AND recruiter_notes IS NULL
 AND EXISTS (
   SELECT 1 FROM public.jobs j WHERE j.id=applications.job_id
   AND j.status='PUBLISHED' AND j.filled_vacancies<j.vacancies
   AND j.recruiter_id<>(SELECT auth.uid())
   AND (j.expires_at IS NULL OR j.expires_at>now())
   AND NOT public.is_users_blocked((SELECT auth.uid()),j.recruiter_id)
   AND (j.resume_requirement<>'MANDATORY' OR applications.resume_id IS NOT NULL)
 )
 AND (resume_id IS NULL OR public.owns_application_resume(resume_id))
);
COMMIT;
