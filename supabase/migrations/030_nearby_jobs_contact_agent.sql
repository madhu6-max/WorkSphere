-- Nearby discovery and consent-based asynchronous recruitment contact requests.
BEGIN;
CREATE OR REPLACE FUNCTION public.find_nearby_jobs(p_lat double precision,p_lng double precision,p_radius integer DEFAULT 100,p_page integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='JOB_SEEKER') THEN
   RAISE EXCEPTION 'Job seeker role required' USING ERRCODE='42501';
 END IF;
 IF p_lat IS NULL OR p_lng IS NULL OR NOT (p_lat BETWEEN -90 AND 90 AND p_lng BETWEEN -180 AND 180)
    OR p_radius IS NULL OR p_radius NOT BETWEEN 1 AND 100 OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 10000 THEN
   RAISE EXCEPTION 'Invalid coordinates, radius or page' USING ERRCODE='22023';
 END IF;
 WITH positioned AS (
   SELECT j.id,j.title,j.employment_type,j.work_mode,j.city,j.state_region,j.country_code,
          j.salary_min,j.salary_max,j.currency_code,j.vacancies-j.filled_vacancies AS open_vacancies,
          6371.0088*2*asin(sqrt(least(1.0,greatest(0.0,
           power(sin(radians(j.latitude-p_lat)/2),2)+cos(radians(p_lat))*cos(radians(j.latitude))*power(sin(radians(j.longitude-p_lng)/2),2)
          )))) AS distance_km
   FROM public.jobs j
   WHERE j.status='PUBLISHED' AND j.recruiter_id<>auth.uid()
    AND j.vacancies>j.filled_vacancies AND (j.expires_at IS NULL OR j.expires_at>now())
    AND j.work_mode IS DISTINCT FROM 'REMOTE'
    AND j.latitude BETWEEN greatest(-90,p_lat-p_radius/110.0) AND least(90,p_lat+p_radius/110.0)
    AND j.longitude BETWEEN -180 AND 180
    AND NOT public.is_users_blocked(auth.uid(),j.recruiter_id)
 ), eligible AS (SELECT * FROM positioned WHERE distance_km<=p_radius),
 items AS (SELECT * FROM eligible ORDER BY distance_km,id LIMIT 20 OFFSET ((p_page-1)*20))
 SELECT jsonb_build_object('total',(SELECT count(*) FROM eligible),'jobs',coalesce((SELECT jsonb_agg(to_jsonb(items) ORDER BY distance_km,id) FROM items),'[]'::jsonb))
 INTO result;
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.find_nearby_jobs(double precision,double precision,integer,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.find_nearby_jobs(double precision,double precision,integer,integer) TO authenticated;

CREATE TABLE public.recruitment_contact_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
 seeker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 recruiter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 transcript text NOT NULL CHECK(char_length(btrim(transcript)) BETWEEN 10 AND 10000),
 consent_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(seeker_id<>recruiter_id),
 UNIQUE(job_id,seeker_id)
);
ALTER TABLE public.recruitment_contact_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recruitment_contact_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.recruitment_contact_requests TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.recruitment_contact_requests TO service_role;
CREATE INDEX recruitment_contact_requests_recruiter_idx ON public.recruitment_contact_requests(recruiter_id,created_at DESC);
CREATE INDEX recruitment_contact_requests_seeker_idx ON public.recruitment_contact_requests(seeker_id);
CREATE POLICY "Participants can view recruitment contact requests" ON public.recruitment_contact_requests
 FOR SELECT TO authenticated USING (seeker_id=(SELECT auth.uid()) OR recruiter_id=(SELECT auth.uid()));
-- The trusted RPC derives both identities and validates the job and consent.
CREATE OR REPLACE FUNCTION public.submit_recruitment_contact(p_job_id uuid,p_transcript text,p_consent boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_uid uuid:=auth.uid(); v_owner uuid; v_id uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR v_uid IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.user_roles WHERE user_id=v_uid AND role='JOB_SEEKER') THEN RAISE EXCEPTION 'Job seeker role required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=v_uid AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now())) THEN
   RAISE EXCEPTION 'Account unavailable' USING ERRCODE='42501'; END IF;
 -- Serialize submissions per seeker to bound repeated contact spam.
 PERFORM 1 FROM public.profiles WHERE id=v_uid FOR UPDATE;
 IF (SELECT count(*) FROM public.recruitment_contact_requests WHERE seeker_id=v_uid AND created_at>now()-interval '1 hour')>=10 THEN
   RAISE EXCEPTION 'Contact rate limit reached; try again later' USING ERRCODE='22023'; END IF;
 IF p_consent IS DISTINCT FROM true OR p_transcript IS NULL OR char_length(btrim(p_transcript)) NOT BETWEEN 10 AND 10000 THEN
   RAISE EXCEPTION 'A consented transcript is required' USING ERRCODE='22023'; END IF;
 SELECT recruiter_id INTO v_owner FROM public.jobs WHERE id=p_job_id AND status='PUBLISHED'
    AND filled_vacancies<vacancies AND (expires_at IS NULL OR expires_at>now()) FOR SHARE;
 IF NOT FOUND OR v_owner=v_uid OR EXISTS(SELECT 1 FROM public.user_blocks WHERE
  (blocker_id=v_uid AND blocked_user_id=v_owner) OR (blocker_id=v_owner AND blocked_user_id=v_uid))
 THEN RAISE EXCEPTION 'Contact is unavailable for this job' USING ERRCODE='42501'; END IF;
 INSERT INTO public.recruitment_contact_requests(job_id,seeker_id,recruiter_id,transcript)
   VALUES(p_job_id,v_uid,v_owner,btrim(p_transcript)) ON CONFLICT(job_id,seeker_id) DO NOTHING RETURNING id INTO v_id;
 IF v_id IS NULL THEN RAISE EXCEPTION 'Contact request already sent for this job' USING ERRCODE='23505'; END IF;
 INSERT INTO public.notifications(user_id,notification_type,title,message,related_job_id)
  VALUES(v_owner,'NEW_MESSAGE','New job contact request','A job seeker shared a consented recruitment conversation. Open My Jobs to review it.',p_job_id);
 RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_recruitment_contact(uuid,text,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.submit_recruitment_contact(uuid,text,boolean) TO authenticated;
COMMIT;
