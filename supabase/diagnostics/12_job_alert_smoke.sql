-- Authorized integration smoke test: SYNTHETIC accounts only. No email/push
-- provider calls, actual credentials, real user rows, or actual file bytes.
-- All fixture DML is inside a deliberately rolled-back PL/pgSQL subtransaction.
-- If any assertion fails, the SQL statement aborts instead. No fixture commits.
-- Execute only on a reviewed integrated WorkSphere database as postgres.
DO $smoke$
DECLARE
 a uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); adm uuid:=gen_random_uuid();
 j uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); v uuid:=gen_random_uuid();
 rs uuid:=gen_random_uuid(); n uuid:=gen_random_uuid(); dev uuid;
 sk uuid; inte uuid; cat uuid; path text:=a::text||'/'||v::text||'/0.pdf';
 rpath text:=w::text||'/resume.pdf'; manifest jsonb; payload jsonb;
 o uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); j2 uuid:=gen_random_uuid();
 checks int:=0; expected int:=15;
BEGIN
 BEGIN
  -- All roles used below are limited to randomly generated fixture accounts.
  INSERT INTO auth.users(id,email,raw_user_meta_data)
    SELECT u, 'ws-smoke-'||u::text||'@example.test',jsonb_build_object('full_name','Synthetic smoke')
      FROM unnest(ARRAY[a,w,x,adm,o,b]) u;
  INSERT INTO public.user_roles(user_id,role) VALUES(adm,'ADMIN');
  IF (SELECT count(*) FROM public.profiles WHERE id=ANY(ARRAY[a,w,x,adm,o,b]))<>6 THEN RAISE EXCEPTION 'Signup trigger failed'; END IF;
  checks:=checks+1;
  SELECT id INTO sk FROM public.skills ORDER BY id LIMIT 1;
  SELECT id INTO inte FROM public.interests ORDER BY id LIMIT 1;
  SELECT id INTO cat FROM public.job_categories WHERE is_active ORDER BY id LIMIT 1;
  IF sk IS NULL OR inte IS NULL OR cat IS NULL THEN RAISE EXCEPTION 'Catalogue missing'; END IF;
  payload:=jsonb_build_object('fullName','Synthetic smoke','selectedSkills',jsonb_build_array(jsonb_build_object('skill_id',sk,'skill_level','INTERMEDIATE')),
    'selectedInterestIds',jsonb_build_array(inte),'enableWorker',true,'enableRecruiter',true,'experienceYears',2,
    'preferredLanguage','en','preferredCountry','IN','preferredCity','Synthetic City','preferredJobTypes',jsonb_build_array('FULL_TIME'),
    'selectedCategoryIds',jsonb_build_array(cat),'availabilityStatus','AVAILABLE','recruiterType','BUSINESS','recruiterCountry','IN');
  PERFORM set_config('request.jwt.claim.sub',a::text,true),set_config('request.jwt.claim.role','authenticated',true),
    set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF auth.uid() IS DISTINCT FROM a OR current_user<>'authenticated' THEN RAISE EXCEPTION 'Role fixture failed'; END IF;
  PERFORM public.save_my_onboarding(payload);
  PERFORM public.save_my_onboarding(payload);
  IF (SELECT count(*) FROM public.user_roles WHERE user_id=a)<>2 OR
     (SELECT count(*) FROM public.worker_availability WHERE worker_id=a)<>1 OR
     NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=a AND onboarding_completed_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Atomic onboarding retry failed'; END IF;
  checks:=checks+1;
  BEGIN
   PERFORM public.save_my_onboarding(payload||jsonb_build_object('userId',w));
   RAISE EXCEPTION 'Injected identity accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
   PERFORM public.activate_my_workspace('ADMIN');
   RAISE EXCEPTION 'Admin role granted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  checks:=checks+1;
  BEGIN
   UPDATE public.recruiter_profiles SET verification_status='VERIFIED' WHERE user_id=a;
   RAISE EXCEPTION 'Self-verification accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  checks:=checks+1;
  INSERT INTO public.jobs(id,recruiter_id,title,description,status,custom_category,work_mode,country_code,resume_requirement)
    VALUES(j,a,'Synthetic Farm Supervisor','Synthetic workflow only','DRAFT','Agriculture','ONSITE','IN','MANDATORY');
  BEGIN
   UPDATE public.jobs SET status='PUBLISHED' WHERE id=j;
   RAISE EXCEPTION 'Unverified publish accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  checks:=checks+1;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true),
    set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  manifest:=jsonb_build_object('evidenceUploadComplete',false,'recruiterType','BUSINESS','countryCode','IN','manifest',jsonb_build_array(jsonb_build_object('path',path)));
  INSERT INTO public.verification_records(id,user_id,verification_type,verification_status,submission_payload)
    VALUES(v,a,'COMBINED_RECRUITER_VERIFICATION','PENDING',manifest);
  IF NOT EXISTS(SELECT 1 FROM public.recruiter_profiles WHERE user_id=a AND verification_status='PENDING') THEN RAISE EXCEPTION 'Pending sync failed'; END IF;
  BEGIN
   PERFORM public.admin_review_verification(w,v,'VERIFIED');
   RAISE EXCEPTION 'Nonadmin review accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
   PERFORM public.admin_review_verification(adm,v,'VERIFIED');
   RAISE EXCEPTION 'Incomplete review accepted';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
  checks:=checks+1;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',x::text,true),set_config('request.jwt.claim.role','authenticated',true),
    set_config('request.jwt.claims',jsonb_build_object('sub',x,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF EXISTS(SELECT 1 FROM public.verification_records WHERE id=v) OR EXISTS(SELECT 1 FROM public.jobs WHERE id=j) THEN RAISE EXCEPTION 'Cross-user private rows visible'; END IF;
  BEGIN
   INSERT INTO storage.objects(bucket_id,name) VALUES('verification-documents',path);
   RAISE EXCEPTION 'Cross-user evidence upload accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  checks:=checks+1;

  PERFORM set_config('request.jwt.claim.sub',a::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  BEGIN
   INSERT INTO storage.objects(bucket_id,name) VALUES('verification-documents',a::text||'/'||v::text||'/wrong.pdf');
   RAISE EXCEPTION 'Nonmanifest object accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO storage.objects(bucket_id,name) VALUES('verification-documents',path);
  IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='verification-documents' AND name=path) THEN RAISE EXCEPTION 'Unattached evidence visible before finalization'; END IF;
  checks:=checks+1;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true),
    set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  UPDATE public.verification_records SET document_path=path,evidence_files=jsonb_build_array(jsonb_build_object('path',path)),
    submission_payload=manifest||'{"evidenceUploadComplete":true}'::jsonb WHERE id=v;
  PERFORM public.admin_review_verification(adm,v,'VERIFIED');
  PERFORM public.admin_review_verification(adm,v,'VERIFIED');
  IF NOT EXISTS(SELECT 1 FROM public.recruiter_profiles WHERE user_id=a AND verification_status='VERIFIED') OR
    (SELECT count(*) FROM public.audit_logs WHERE entity_id=v AND action='ADMIN_VERIFICATION_DECISION')<>1 OR
    (SELECT count(*) FROM public.notifications WHERE user_id=a AND notification_type='VERIFICATION_UPDATE')<>1
  THEN RAISE EXCEPTION 'Verification transaction or retry failed'; END IF;
  checks:=checks+1;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',a::text,true),set_config('request.jwt.claim.role','authenticated',true),
    set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='verification-documents' AND name=path) THEN RAISE EXCEPTION 'Attached evidence inaccessible to owner'; END IF;
  BEGIN
   UPDATE public.jobs SET status='PUBLISHED' WHERE id=j;
   RAISE EXCEPTION 'Category evidence bypass';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  checks:=checks+1;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  INSERT INTO public.verification_records(user_id,verification_type,verification_status,document_path,submission_payload)
    VALUES(a,'JOB_CATEGORY_EVIDENCE','VERIFIED','synthetic-category.pdf','{"categoryBucket":"AGRICULTURE","countryCode":"IN"}');
  INSERT INTO public.worker_profiles(user_id,preferred_country,preferred_city,preferred_job_types)
    SELECT u,'IN','Synthetic City',ARRAY['FULL_TIME'] FROM unnest(ARRAY[w,x,o,b]) u;
  INSERT INTO public.user_skills(user_id,skill_id,skill_level)
    SELECT u,sk,'INTERMEDIATE' FROM unnest(ARRAY[w,o,b]) u;
  INSERT INTO public.notification_preferences(user_id,matching_jobs_enabled,urgent_jobs_enabled,email_opt_in,email_enabled,frequency)
    VALUES(w,true,true,true,true,'INSTANT'),(o,false,false,false,false,'INSTANT');
  INSERT INTO public.user_blocks(blocker_id,blocked_user_id) VALUES(b,a);
  UPDATE public.jobs SET employment_type='FULL_TIME',city='Synthetic City' WHERE id=j;
  INSERT INTO public.job_skills(job_id,skill_id,is_required) VALUES(j,sk,true);
  IF EXISTS(SELECT 1 FROM public.notifications WHERE related_job_id=j) THEN RAISE EXCEPTION 'Draft dispatched notification'; END IF;
  checks:=checks+1;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',a::text,true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.jobs SET status='PUBLISHED' WHERE id=j;
  IF NOT EXISTS(SELECT 1 FROM public.jobs WHERE id=j AND status='PUBLISHED') THEN RAISE EXCEPTION 'Qualified publication failed'; END IF;
  checks:=checks+1;


  EXECUTE 'RESET ROLE';
  IF NOT EXISTS(SELECT 1 FROM public.notifications WHERE user_id=w AND related_job_id=j AND notification_type='NEW_MATCHING_JOB')
    OR EXISTS(SELECT 1 FROM public.notifications WHERE user_id IN (a,x,o,b) AND related_job_id=j) THEN RAISE EXCEPTION 'Normal matching notification incorrect'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.notification_email_outbox q JOIN public.notifications n ON n.id=q.notification_id WHERE n.related_job_id=j AND n.user_id=w) THEN RAISE EXCEPTION 'Email opt-in queue missing'; END IF;
  IF EXISTS(SELECT 1 FROM public.audit_logs WHERE entity_id=j AND action='JOB_NOTIFICATION_DISPATCH_FAILED') THEN RAISE EXCEPTION 'Job dispatch logged a failure'; END IF;
  checks:=checks+1;
  PERFORM set_config('request.jwt.claim.sub',a::text,true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.notify_matching_workers_for_job(j);
  INSERT INTO public.jobs(id,recruiter_id,title,description,status,custom_category,work_mode,country_code,city,employment_type,urgent)
    VALUES(j2,a,'Synthetic urgent job','Synthetic workflow only','DRAFT','Agriculture','ONSITE','IN','Synthetic City','FULL_TIME',true);
  INSERT INTO public.job_skills(job_id,skill_id,is_required) VALUES(j2,sk,true);
  UPDATE public.jobs SET status='PUBLISHED' WHERE id=j2;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.notifications WHERE related_job_id=j AND user_id=w)<>1
    OR (SELECT count(*) FROM public.notifications WHERE related_job_id=j2 AND user_id=w AND notification_type='URGENT_JOB_MATCH')<>1
    OR EXISTS(SELECT 1 FROM public.notifications WHERE related_job_id=j2 AND user_id IN (a,x,o,b)) THEN RAISE EXCEPTION 'Duplicate or urgent alert incorrect'; END IF;
  checks:=checks+1;
  RAISE EXCEPTION USING ERRCODE='WS001',MESSAGE='Rollback successful alert fixture';
 EXCEPTION WHEN SQLSTATE 'WS001' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id=ANY(ARRAY[a,w,x,adm,o,b]))
  OR EXISTS(SELECT 1 FROM public.jobs WHERE id IN(j,j2))
  OR EXISTS(SELECT 1 FROM public.notifications WHERE related_job_id IN(j,j2)) THEN RAISE EXCEPTION 'Alert fixture persisted'; END IF;
 checks:=checks+1;
 IF checks<>expected THEN RAISE EXCEPTION 'Unexpected check count: %',checks; END IF;
 RAISE NOTICE 'WORKSPHERE % matching alert and workflow checks passed; fixtures rolled back',checks;
END
$smoke$;
