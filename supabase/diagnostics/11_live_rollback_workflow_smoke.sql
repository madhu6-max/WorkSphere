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
 checks int:=0; expected int:=20;
BEGIN
 BEGIN
  -- All roles used below are limited to randomly generated fixture accounts.
  INSERT INTO auth.users(id,email,raw_user_meta_data)
    SELECT u, 'ws-smoke-'||u::text||'@example.test',jsonb_build_object('full_name','Synthetic smoke')
      FROM unnest(ARRAY[a,w,x,adm]) u;
  INSERT INTO public.user_roles(user_id,role) VALUES(adm,'ADMIN');
  IF (SELECT count(*) FROM public.profiles WHERE id=ANY(ARRAY[a,w,x,adm]))<>4 THEN RAISE EXCEPTION 'Signup trigger failed'; END IF;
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
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',a::text,true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.jobs SET status='PUBLISHED' WHERE id=j;
  IF NOT EXISTS(SELECT 1 FROM public.jobs WHERE id=j AND status='PUBLISHED') THEN RAISE EXCEPTION 'Qualified publication failed'; END IF;
  checks:=checks+1;

  PERFORM set_config('request.jwt.claim.sub',w::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',w,'role','authenticated')::text,true);
  BEGIN
   INSERT INTO public.applications(job_id,worker_id) VALUES(j,w);
   RAISE EXCEPTION 'Required resume bypass';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO storage.objects(bucket_id,name) VALUES('resumes',rpath);
  INSERT INTO public.resumes(id,worker_id,file_name,storage_path) VALUES(rs,w,'resume.pdf',rpath);
  INSERT INTO public.applications(job_id,worker_id,resume_id,cover_message) VALUES(j,w,rs,'Synthetic application');
  IF NOT EXISTS(SELECT 1 FROM public.applications WHERE job_id=j AND worker_id=w) THEN RAISE EXCEPTION 'Application failed'; END IF;
  checks:=checks+1;
  INSERT INTO public.conversations(id,job_id,worker_id,recruiter_id) VALUES(c,j,w,a);
  INSERT INTO public.messages(conversation_id,sender_id,message_content) VALUES(c,w,'Synthetic message');
  checks:=checks+1;

  PERFORM set_config('request.jwt.claim.sub',x::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',x,'role','authenticated')::text,true);
  IF EXISTS(SELECT 1 FROM public.applications WHERE job_id=j) OR EXISTS(SELECT 1 FROM public.resumes WHERE id=rs)
      OR EXISTS(SELECT 1 FROM public.messages WHERE conversation_id=c)
      OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='resumes' AND name=rpath)
  THEN RAISE EXCEPTION 'Private application, resume or message visible'; END IF;
  BEGIN
   INSERT INTO public.messages(conversation_id,sender_id,message_content) VALUES(c,x,'Forbidden');
   RAISE EXCEPTION 'Unrelated message accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  checks:=checks+1;
  PERFORM set_config('request.jwt.claim.sub',a::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  IF NOT EXISTS(SELECT 1 FROM public.resumes WHERE id=rs) OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='resumes' AND name=rpath)
    OR NOT EXISTS(SELECT 1 FROM public.messages WHERE conversation_id=c) THEN RAISE EXCEPTION 'Recruiter access failed'; END IF;
  PERFORM public.mark_conversation_messages_read(c);
  IF NOT EXISTS(SELECT 1 FROM public.messages WHERE conversation_id=c AND read_at IS NOT NULL) THEN RAISE EXCEPTION 'Read acknowledgement failed'; END IF;
  checks:=checks+1;

  PERFORM set_config('request.jwt.claim.sub',w::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',w,'role','authenticated')::text,true);
  INSERT INTO public.notification_preferences(user_id,email_opt_in,email_enabled,push_enabled,frequency)
    VALUES(w,true,true,true,'INSTANT') ON CONFLICT(user_id) DO UPDATE SET email_opt_in=true,email_enabled=true,push_enabled=true,frequency='INSTANT';
  BEGIN
   PERFORM 1 FROM public.notification_email_outbox;
   RAISE EXCEPTION 'Email queue visible';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
   PERFORM 1 FROM public.notification_push_devices;
   RAISE EXCEPTION 'Device records visible';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  checks:=checks+1;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  dev:=public.register_notification_push_device(w,'https://fcm.googleapis.com/fcm/send/smoke-'||w::text,repeat('A',87),repeat('B',22));
  INSERT INTO public.notifications(id,user_id,notification_type,title,message) VALUES(n,w,'NEW_MESSAGE','Synthetic','Synthetic');
  IF NOT EXISTS(SELECT 1 FROM public.notification_email_outbox WHERE notification_id=n) OR
     NOT EXISTS(SELECT 1 FROM public.notification_push_outbox WHERE notification_id=n AND device_id=dev) THEN RAISE EXCEPTION 'Outbox queue failed'; END IF;
  checks:=checks+1;
  UPDATE public.notification_preferences SET push_enabled=false WHERE user_id=w;
  IF NOT EXISTS(SELECT 1 FROM public.notification_push_outbox WHERE notification_id=n AND device_id=dev AND status='SKIPPED') THEN RAISE EXCEPTION 'Push opt-out failed'; END IF;
  checks:=checks+1;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','anon',true),set_config('request.jwt.claims','{"role":"anon"}',true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
   PERFORM public.activate_my_workspace('RECRUITER');
   RAISE EXCEPTION 'Anonymous activation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  checks:=checks+1;
  EXECUTE 'RESET ROLE';
  -- Final branch intentionally rolls back all fixtures, including trigger writes.
  RAISE EXCEPTION USING ERRCODE='WS001',MESSAGE='Rollback successful synthetic fixture';
 EXCEPTION WHEN SQLSTATE 'WS001' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id=ANY(ARRAY[a,w,x,adm]))
  OR EXISTS(SELECT 1 FROM public.jobs WHERE id=j)
  OR EXISTS(SELECT 1 FROM storage.objects WHERE name IN (path,rpath))
  OR EXISTS(SELECT 1 FROM public.notifications WHERE id=n) THEN RAISE EXCEPTION 'Synthetic fixture persisted'; END IF;
 checks:=checks+1;
 IF checks<>expected THEN RAISE EXCEPTION 'Unexpected smoke check count: %',checks; END IF;
 -- The checked fixture subtransaction was rolled back; this marker is only session-local.
 PERFORM set_config('worksphere.smoke_checks',checks::text,true);
 RAISE NOTICE 'WORKSPHERE % checks passed; all synthetic fixtures rolled back',checks;
END
$smoke$;
